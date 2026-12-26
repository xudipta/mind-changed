import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { redact } from '../scripts/redact.mjs';
import { logPath, toEntry } from '../scripts/record.mjs';
import { check, facts, hints, judge, layout, page, readLog } from '../scripts/map.mjs';

const act = (id, ok = true, target = id) => ({ id, type: 'action', tool: 'Bash', target, ok });

test('secrets are hidden and ordinary text is kept', () => {
  const secrets = ['sk-ant-REDACTED', `ghp_${'a1'.repeat(18)}`, 'AKIAABCDEFGHIJKLMNOP', 'hunter2hunter2'];
  const text = `curl -H "Authorization: Bearer ${secrets[0]}" ${secrets[1]} ${secrets[2]} DB_PASSWORD=${secrets[3]}`;
  for (const s of secrets) assert.ok(!redact(text).includes(s), s);
  assert.ok(!redact('postgres://me:pa55word@host/db').includes('pa55word'));
  assert.equal(redact('npm test -- login'), 'npm test -- login');
});

test('the recorder saves a short note and no output', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mindchanged-'));
  const send = (event) => execFileSync('node', [new URL('../scripts/record.mjs', import.meta.url).pathname], {
    input: typeof event === 'string' ? event : JSON.stringify({ session_id: 'abc-1', ...event }),
    env: { ...process.env, CLAUDE_PLUGIN_DATA: dir },
  });
  send({ hook_event_name: 'UserPromptSubmit', prompt: 'Fix the login' });
  send({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { stdout: 'PRIVATE OUTPUT' } });
  send({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'npm run lint' }, error: 'Exit code 1' });
  send({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'node "/x/scripts/map.mjs" facts' } });
  send('not json');
  const file = logPath(dir, 'abc-1');
  assert.ok(!readFileSync(file, 'utf8').includes('PRIVATE OUTPUT'));
  assert.deepEqual(readLog(file).map((e) => [e.id, e.ok]), [['p1', undefined], ['a1', true], ['a2', false]]);
  assert.match(facts(readLog(file)), /a2 {2}Bash: npm run lint \(failed: Exit code 1\)/);
  rmSync(dir, { recursive: true });
});

test('a session id cannot point outside the log folder', () => {
  assert.equal(logPath('/data', '../../etc/x'), join('/data', 'sessions', 'etcx.jsonl'));
});

test('file contents are never recorded', () => {
  const e = toEntry({ hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: 'a.txt', content: 'SECRET BODY' } });
  assert.ok(!JSON.stringify(e).includes('SECRET BODY'));
});

test('claims are judged against the record', () => {
  const log = [act('a1'), act('a2', false)];
  const claim = (...evidence) => judge({ kind: 'claim', text: 'x', evidence }, log);
  assert.equal(claim('a1').warn, undefined);
  assert.equal(claim().label, 'Said, no matching action');
  assert.equal(claim('a99').label, 'Said, no matching action');
  assert.equal(claim('a2').label, 'Said, but the action failed');
  assert.equal(judge({ kind: 'claim', text: 'x' }, []).label, 'Said, could not be checked');
});

test('an action without a record is marked as memory', () => {
  assert.equal(judge({ kind: 'did', text: 'x' }, [act('a1')]).label, 'Did, from memory');
  assert.equal(judge({ kind: 'did', text: 'x', evidence: ['a1'] }, [act('a1')]).solid, true);
});

test('repeats and failures are pointed out', () => {
  const log = [act('a1', true, 'x'), act('a2', true, 'x'), act('a3', false, 'x')];
  assert.deepEqual(hints(log), ['Repeated 3 times: a1, a2, a3', 'Failed: a3']);
});

test('bad maps are refused with a reason', () => {
  const s = (branch) => ({ kind: 'did', text: 'x', branch });
  assert.deepEqual(check({ title: 't', stops: [s(), s('a'), s(), s('b')] }), []);
  assert.match(check({ title: 't', stops: [s(), s('a'), s(), s('a')] }).join(), /already ended/);
  assert.match(check({ title: 't', stops: [s(), s('a'), s('b'), s('c'), s('d')] }).join(), /at most 3/);
  assert.match(check({ title: 't', stops: [s('a'), s()] }).join(), /first stop/);
  assert.match(check({ title: 't', stops: [{ kind: 'odd', text: 'x' }, s()] }).join(), /"kind"/);
  assert.match(check({}).join(), /title/);
});

test('branches leave from the main line and end or join', () => {
  const s = (branch, joins) => ({ branch, joins });
  assert.deepEqual(layout([s(), s('a'), s('b'), s('b', true), s()]), {
    lanes: [0, 2, 1, 1, 0],
    lines: [{ from: 0, last: 1, lane: 2, to: null }, { from: 0, last: 3, lane: 1, to: 4 }],
  });
});

test('text from the session cannot run as code on the page', () => {
  const bad = '<img src=x onerror=alert(1)></script>';
  const html = page({ title: bad, stops: [{ kind: 'you', text: bad, branch: undefined }, { kind: 'claim', text: '$& ok', detail: bad }] }, []);
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('$&amp; ok'));
  assert.ok(!html.includes('{{'));
});

test('the files the hooks and skill point to exist', () => {
  for (const f of ['../hooks/hooks.json', '../scripts/record.mjs', '../scripts/map.mjs', '../scripts/page.html', '../skills/map/SKILL.md']) {
    assert.ok(existsSync(new URL(f, import.meta.url)), f);
  }
});
