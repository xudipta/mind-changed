// node map.mjs facts <log>                      prints what the recorder saw, with an id for each action
// node map.mjs page <log> <map.json> <out.html>  checks the map against the record and writes the page
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { redact } from './redact.mjs';

const KINDS = ['you', 'did', 'said', 'claim', 'turn', 'answer'];
const MAX_STOPS = 20;
const MAX_SIDE_BY_SIDE = 3;

export const readLog = (path) => {
  if (!path || !existsSync(path)) return [];
  let prompts = 0;
  let actions = 0;
  const seen = new Set();
  return readFileSync(path, 'utf8').split('\n').flatMap((line) => {
    try {
      const e = JSON.parse(line);
      if (e.ref && seen.has(e.ref)) return []; // the same message can arrive twice in a project thread
      if (e.ref) seen.add(e.ref);
      if (e.type === 'prompt') return [{ ...e, id: `p${++prompts}` }];
      if (e.type === 'action') return [{ ...e, id: `a${++actions}` }];
    } catch { /* skip a damaged line */ }
    return [];
  });
};

export const describe = (e) =>
  e.type === 'prompt'
    ? `You: ${e.text}`
    : `${e.tool}${e.target ? `: ${e.target}` : ''} (${e.ok ? 'ran' : `failed${e.error ? `: ${e.error}` : ''}`})`;

// Things the record alone can point out.
export const hints = (log) => {
  const actions = log.filter((e) => e.type === 'action');
  const groups = new Map();
  for (const e of actions) {
    if (!e.target) continue;
    const key = `${e.tool}\n${e.target}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const out = [];
  for (const group of groups.values()) {
    if (group.length >= 3) out.push(`Repeated ${group.length} times: ${group.map((e) => e.id).join(', ')}`);
  }
  for (const e of actions) if (!e.ok) out.push(`Failed: ${e.id}`);
  return out;
};

export const facts = (log) => {
  if (!log.length) return 'NO RECORD. The recorder saw nothing in this session, so the page will say it is from memory.';
  const found = hints(log);
  return [
    ...log.map((e) => `${e.id}  ${describe(e)}${e.helper ? ' [helper agent]' : ''}`),
    ...(found.length ? ['', 'Worth checking:', ...found] : []),
  ].join('\n');
};

export const check = (map) => {
  const errors = [];
  const stops = Array.isArray(map?.stops) ? map.stops : [];
  if (!map?.title) errors.push('The map needs a "title".');
  if (stops.length < 2 || stops.length > MAX_STOPS) errors.push(`Use 2 to ${MAX_STOPS} stops. This map has ${stops.length}.`);
  if (stops[0]?.branch) errors.push('The first stop cannot be on a branch.');
  const closed = new Set();
  let run = new Set();
  let last;
  stops.forEach((s, i) => {
    const at = `Stop ${i + 1}`;
    if (!KINDS.includes(s.kind)) errors.push(`${at}: "kind" must be one of ${KINDS.join(', ')}.`);
    if (!s.text) errors.push(`${at}: "text" is missing.`);
    if (s.evidence !== undefined && !Array.isArray(s.evidence)) errors.push(`${at}: "evidence" must be a list of ids.`);
    if (s.branch !== last) {
      if (last) closed.add(last);
      if (s.branch && closed.has(s.branch)) errors.push(`${at}: branch "${s.branch}" already ended. Keep its stops together.`);
    }
    run = s.branch ? run.add(s.branch) : new Set();
    if (s.branch && run.size === MAX_SIDE_BY_SIDE + 1) errors.push(`${at}: at most ${MAX_SIDE_BY_SIDE} branches can leave one stop.`);
    last = s.branch;
  });
  return errors;
};

// The label and the warning come from the record, not from Claude.
export const judge = (stop, log) => {
  const ids = stop.evidence ?? [];
  const found = ids.map((id) => log.find((e) => e.id === id)).filter(Boolean);
  const actions = found.filter((e) => e.type === 'action');
  const recorded = found.map(describe);
  if (stop.kind === 'claim') {
    if (!log.length) return { label: 'Said, could not be checked', warn: true, note: 'There is no record of this session to check it against.', recorded };
    if (!actions.length) return { label: 'Said, no matching action', warn: true, note: 'No recorded action was found for this claim.', recorded };
    if (!actions.some((e) => e.ok)) return { label: 'Said, but the action failed', warn: true, note: 'Every action behind this claim failed.', recorded };
    return { label: 'Said, with a matching action', recorded };
  }
  if (stop.kind === 'did') {
    if (!actions.length) return { label: 'Did, from memory', memory: true, recorded };
    return { label: actions.every((e) => !e.ok) ? 'Did, failed' : 'Did', solid: true, recorded };
  }
  return { label: { you: 'You', said: 'Said', turn: 'Changed its mind', answer: 'Answer' }[stop.kind], turn: stop.kind === 'turn', recorded };
};

// Gives each stop a line to sit on. The first branch in a group sits furthest out, so lines do not cross.
export const layout = (stops) => {
  const lanes = stops.map(() => 0);
  const lines = [];
  for (let i = 0; i < stops.length;) {
    if (!stops[i].branch) { i++; continue; }
    const from = i - 1;
    const group = [];
    while (i < stops.length && stops[i].branch) {
      const name = stops[i].branch;
      const first = i;
      while (i < stops.length && stops[i].branch === name) i++;
      group.push({ from, first, last: i - 1, joins: stops[i - 1].joins && i < stops.length });
    }
    group.forEach((b, n) => {
      const lane = group.length - n;
      for (let k = b.first; k <= b.last; k++) lanes[k] = lane;
      lines.push({ from: b.from, last: b.last, lane, to: b.joins ? i : null });
    });
  }
  return { lanes, lines };
};

const esc = (text) =>
  redact(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const page = (map, log) => {
  const template = readFileSync(new URL('./page.html', import.meta.url), 'utf8');
  const judged = map.stops.map((s) => ({ ...s, ...judge(s, log) }));
  const { lanes, lines } = layout(map.stops);
  const look = [...judged.entries()]
    .filter(([, s]) => s.warn || s.turn || s.label === 'Did, failed')
    .sort(([, a], [, b]) => Number(Boolean(b.warn)) - Number(Boolean(a.warn)))
    .slice(0, 4);
  const nav = look.length
    ? `<nav aria-label="Worth a look">${look.map(([i, s]) => `<a href="#stop${i}"><b>${esc(s.text)}</b><span class="dim">${esc(s.label)}</span></a>`).join('')}</nav>`
    : '';
  const stops = judged.map((s, i) => {
    const more = [s.detail, s.note].filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('')
      + (s.recorded.length ? `<p>From the record:</p><ul>${s.recorded.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '');
    const head = `<small>${esc(s.label)}</small><b>${esc(s.text)}</b>`;
    return `<div class="stop${s.warn ? ' warn' : ''}" id="stop${i}">${more
      ? `<button id="open${i}" aria-expanded="${Boolean(s.warn)}" aria-controls="more${i}">${head}</button><div class="more" id="more${i}"${s.warn ? '' : ' hidden'}>${more}</div>`
      : `<div class="plain">${head}</div>`}</div>`;
  }).join('\n');
  const source = log.length
    ? 'Solid stops come from a record made while Claude worked. Hollow stops are words, from you or from Claude, or actions with no record. Claude’s reasons may not match how it really decided.'
    : 'There is no record of this session, so Claude wrote this whole map from memory. Check anything that matters.';
  const data = { lanes, lines, dots: judged.map((s) => (s.warn ? 'warn' : s.solid ? 'solid' : 'hollow')) };
  const fill = {
    TITLE: esc(map.title), SUBTITLE: esc(map.subtitle ?? ''), NAV: nav, STOPS: stops, SOURCE: source,
    GUTTER: String(56 + 24 * Math.max(...lanes)), DATA: JSON.stringify(data),
  };
  return template.replace(/\{\{([A-Z]+)\}\}/g, (_, key) => fill[key]);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, logFile, mapFile, outFile] = process.argv.slice(2);
  const log = readLog(logFile);
  if (command === 'facts') {
    console.log(facts(log));
  } else if (command === 'page' && mapFile && outFile) {
    let map;
    try {
      map = JSON.parse(readFileSync(mapFile, 'utf8'));
    } catch (e) {
      console.error(`Could not read ${mapFile}: ${e.message}`);
      process.exit(1);
    }
    const errors = check(map);
    if (errors.length) {
      console.error(errors.join('\n'));
      process.exit(1);
    }
    writeFileSync(outFile, page(map, log));
    const unknown = [...new Set(map.stops.flatMap((s) => s.evidence ?? []))].filter((id) => !log.some((e) => e.id === id));
    console.log(`Wrote ${outFile}`);
    if (unknown.length) console.log(`Not in the record, so ignored: ${unknown.join(', ')}`);
    map.stops.forEach((s, i) => { const j = judge(s, log); if (j.warn) console.log(`Marked stop ${i + 1}: ${j.label}`); });
  } else {
    console.error('Usage: map.mjs facts <log> | map.mjs page <log> <map.json> <out.html>');
    process.exit(1);
  }
}
