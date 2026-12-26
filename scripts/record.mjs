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

export const toEntry = (event, time = new Date().toISOString()) => {
  if (event.hook_event_name === 'UserPromptSubmit') {
    return { time, type: 'prompt', text: short(event.prompt, 240) };
  }
  if (!['PostToolUse', 'PostToolUseFailure'].includes(event.hook_event_name)) return null;
  const failed = event.hook_event_name === 'PostToolUseFailure';
  return {
    time,
    type: 'action',
    tool: short(event.tool_name, 80),
    target: target(event.tool_input),
    ok: !failed,
    ...(failed && { error: short(event.error, 160) }),
    ...(event.agent_id && { helper: true }),
  };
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
    const ours = JSON.stringify(event.tool_input ?? '').includes('scripts/map.mjs');
    const entry = dataDir && event.session_id && !ours && toEntry(event);
    if (entry) {
      const file = logPath(dataDir, event.session_id);
      mkdirSync(join(dataDir, 'sessions'), { recursive: true });
      appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      if (entry.type === 'prompt') removeOldLogs(join(dataDir, 'sessions'));
    }
  } catch {
    // A missing note is better than a broken session.
  }
}
