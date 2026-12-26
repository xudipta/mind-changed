// Runs as a hook after each prompt and each action. Adds one short line to this session's log.
// It never saves file contents or what a command printed, and it never interrupts the session.
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { short } from './redact.mjs';

const KEEP_DAYS = 30;

export const logPath = (dataDir, sessionId) =>
  join(dataDir, 'sessions', `${String(sessionId).replace(/[^A-Za-z0-9_-]/g, '')}.jsonl`);

const target = (input = {}) => {
  const value =
    input.command ?? input.file_path ?? input.notebook_path ?? input.url ?? input.query ?? input.pattern ??
    input.skill ?? input.description ?? input.title ?? '';
  return typeof value === 'string' ? short(value, 160) : '';
};

const decode = (text) =>
  text.replace(/&(lt|gt|quot|#34|#39|amp);/g, (_, c) => ({ lt: '<', gt: '>', quot: '"', '#34': '"', '#39': "'", amp: '&' })[c]);

// In a project thread, Claude Code wraps each message in tags and adds notes from the system and other agents.
const WRAPPED = /^(<(wake|coordinator-relay|relay|session-context)[\s>]|A message from (this project|another thread)|\[SYSTEM NOTIFICATION|\[Latest talk, last line )/;

// Returns what the person wrote. An empty list means that nobody wrote anything.
export const personWords = (prompt) => {
  const text = String(prompt ?? '').replace(/<(system-reminder|system-note|task-notification)(\s[^>]*)?>[\s\S]*?<\/\1>/g, '').trim();
  if (!WRAPPED.test(text)) return text ? [{ text }] : [];
  return [...text.matchAll(/<(message|cited)\s([^>]*)>([\s\S]*?)<\/\1>/g)].flatMap(([, tag, attributes, words]) => {
    const get = (name) => attributes.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
    const person = tag === 'message' ? get('from') === 'human' && get('trust') !== 'peer' : get('author') === 'user';
    return person && words.trim() ? [{ text: decode(words), ref: get('id') }] : [];
  });
};

export const toEntries = (event, time = new Date().toISOString()) => {
  if (event.hook_event_name === 'UserPromptSubmit') {
    return personWords(event.prompt).map(({ text, ref }) => ({ time, type: 'prompt', text: short(text, 240), ...(ref && { ref }) }));
  }
  if (!['PostToolUse', 'PostToolUseFailure'].includes(event.hook_event_name)) return [];
  const failed = event.hook_event_name === 'PostToolUseFailure';
  return [{
    time,
    type: 'action',
    tool: short(event.tool_name, 80),
    target: target(event.tool_input),
    ok: !failed,
    ...(failed && { error: short(event.error, 160) }),
    ...(event.agent_id && { helper: true }),
  }];
};

// True only for a command that does nothing but make the map.
export const isMapCommand = (event, root) => {
  const command = event.tool_name === 'Bash' && String(event.tool_input?.command ?? '').trim();
  if (!command || !root || /[;&|\n`]|\$\(/.test(command)) return false;
  return ['"', "'", ''].some((q) => command.startsWith(`node ${q}${root}/scripts/map.mjs${q} `));
};

const removeOldLogs = (dir) => {
  const cutoff = Date.now() - KEEP_DAYS * 864e5;
  for (const name of readdirSync(dir)) {
    const file = join(dir, name);
    if (name.endsWith('.jsonl') && statSync(file).mtimeMs < cutoff) unlinkSync(file);
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const event = JSON.parse(readFileSync(0, 'utf8'));
    const dataDir = process.env.CLAUDE_PLUGIN_DATA;
    const skip = !dataDir || !event.session_id || isMapCommand(event, process.env.CLAUDE_PLUGIN_ROOT);
    const entries = skip ? [] : toEntries(event);
    if (entries.length) {
      const file = logPath(dataDir, event.session_id);
      mkdirSync(join(dataDir, 'sessions'), { recursive: true });
      appendFileSync(file, entries.map((e) => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600 });
      if (entries[0].type === 'prompt') removeOldLogs(join(dataDir, 'sessions'));
    }
  } catch {
    // A missing note is better than a broken session.
  }
}
