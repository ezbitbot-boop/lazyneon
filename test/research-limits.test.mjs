import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const skill = read('skills/ulw-research/SKILL.md');
const wave = read('skills/ulw-research/references/wave-composition.md');
const failures = read('skills/ulw-research/references/failure-modes.md');

test('research retry summaries use the ulw schedule and stop immediately at either terminal condition', () => {
 for (const text of [skill, failures]) {
  const rule = text.split('\n').find(line => /429/.test(line) && /cap|back off|backoff/i.test(line));
  assert.match(rule, /skills\/ulw\/SKILL\.md/);
  assert.match(rule, /third 429 or 0% quota.*immediately/i);
  assert.doesNotMatch(rule, /120\s*s/);
 }
 const canonical = read('skills/ulw/SKILL.md').split('\n').find(line => line.includes('**429 규칙**'));
 assert.match(canonical, /30초.*60초.*세 번째 429이거나 quota 0%면 재시도하지 않고/);
});

test('expansion workers receive the remaining budget and respect explicit stop and approval conditions', () => {
 const prompt = wave.match(/Prompt: "TASK: expansion wave[\s\S]*?## EXPAND tail/)[0];
 for (const field of ['time', 'calls', 'lanes', 'waves']) assert.ok(prompt.includes(`<remaining ${field}>`));
 assert.doesNotMatch(wave + failures, /budgets do not apply|those rules do not bind this mode|convergence rules only/i);
 const rules = read('rules/AGENTS.md');
 const continuation = rules.split('\n').find(line => line.includes('**Goal continuation**'));
 assert.match(continuation, /goal is met.*user stops.*budget.*approval/i);
});

test('research dispatches collect counterevidence and session review consumes no external lane', () => {
 for (const text of [skill, wave, failures]) {
  assert.doesNotMatch(text, /Role: "skeptic"|dispatch.*attack wave|dedicated `Model: roleModel` attack wave|inherit"` for all lanes/i);
  assert.match(text, /counterevidence/i);
 }
 assert.match(wave, /session review.*does not count.*lane/i);
});
