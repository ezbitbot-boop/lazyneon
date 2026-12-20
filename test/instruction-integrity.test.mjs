import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { classifyTask, executeGate } from '../scripts/classify-task.mjs';

const script = fileURLToPath(new URL('../scripts/instruction-integrity.mjs', import.meta.url));
const routing = JSON.parse(fs.readFileSync(new URL('../skills/ulw/references/model-routing.json', import.meta.url)));
const helium = 'gemini-helium-high';
const neon = 'gemini-4-neon-high';
const file = 'rules/guide.md';
const duplicate = 'R1: Always run tests\r\nR1: Always run tests';
const conflict = 'Always run tests\nNever run tests';
const normal = 'R1: Always run tests\nR2: Save logs';
const refs = ['“Always run tests” [source:rules/guide.md:1]', '“Never run tests” [source:rules/guide.md:2]'];
const issue = { verdict: '충돌', strength: 'strong', citations: refs };
const review = (findings = [issue]) => ({ model: helium, findings });
const agree = () => ({ model: neon, verdicts: ['충돌'] });

function fixture(t, text = conflict) {
 const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-integrity-'));
 t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
 fs.mkdirSync(path.join(cwd, 'rules'));
 const write = content => fs.writeFileSync(path.join(cwd, file), content);
 write(text);
 const scope = { cwd, role: 'implementation', changed_files: [file], modelName: neon };
 // Each call is a separate instruction change unless the test names the run; rounds persist per run.
 let calls = 0;
 const run = async (adapter, options = scope, config = routing) => {
  const { runIntegrity } = await import('../scripts/instruction-integrity.mjs');
  return runIntegrity({ conversationId: `fixture-${++calls}`, ...options }, adapter, config);
 };
 return { cwd, scope, write, run };
}

test('precheck batches duplicate keys, opposing directives and clean instructions before semantic review', async t => {
 const { run, write } = fixture(t);
 for (const [text, expected] of [[duplicate, ['중복']], [conflict, ['충돌']], [normal, []],
  ['A: Never run tests\nB: Always run tests', ['충돌']], ['배포 금지\n배포 필수', ['충돌']], ['MUST save logs\nMUST NOT save logs', ['충돌']]]) {
  write(text);
  let input;
  await run({ review: request => { input = request; return review([]); } });
  assert.equal(input.model, helium);
  assert.deepEqual(input.candidates.map(c => c.verdict), expected);
  if (expected.length) assert.deepEqual(input.candidates[0].lines, [1, 2].map(line => ({ file, line })));
 }
});

test('classifier schedules important stages and changed instructions without changing Hydrogen workers', () => {
 const task = classifyTask('plan and implement 4 files then final review', { modelName: neon });
 assert.equal(task.steps.find(s => s.role === 'implementation').model, 'gemini-4-hydrogen-high');
 for (const role of ['plan', 'worker_verification', 'final_review', 'verdict_review']) {
  assert.equal(task.steps.find(s => s.role === role)?.integrity?.model, helium, role);
 }
 for (const changed of ['AGENTS.md', 'skills/a/SKILL.md', 'playbooks/x.md', 'config/x.json', '.github/workflows/test.yml']) {
  const result = classifyTask('edit', { changed_files: [changed], modelName: neon });
  assert.equal(result.steps[0].integrity.status, 'pending');
 }
 assert.equal(classifyTask('edit', { changed_files: ['src/a.js'] }).steps[0].integrity, undefined);
});

test('an approved fix is followed by a fresh read and another semantic review', async t => {
 const { run, write } = fixture(t);
 const seen = [];
 const result = await run({
  review: request => {
   seen.push(JSON.parse(request.materials.text).blocks[0].text);
   return review(request.candidates.length ? [issue] : []);
  },
  confirm: agree,
  repair: findings => { assert.deepEqual(findings[0].citations, refs); write(normal); },
 });
 assert.deepEqual(seen, [conflict, normal]);
 assert.equal(result.status, 'passed');
 assert.equal(result.round, 2);
});

test('still unresolved on the third review reports to a human without a fourth call or unchecked edit', async t => {
 const { run } = fixture(t);
 let reviews = 0, fixes = 0;
 const result = await run({ review: () => { reviews++; return review(); }, confirm: agree, repair: () => { fixes++; } });
 assert.equal(result.status, 'human_review');
 assert.equal(reviews, 3);
 assert.equal(fixes, 2);
 assert.deepEqual(result.findings[0].citations, refs);
});

test('fabricated line, altered whitespace, out-of-scope source and missing quote fail Lazyel verification', async t => {
 const { run } = fixture(t);
 for (const bad of [refs[0].replace(':1]', ':99]'), refs[0].replace('run ', 'run  '),
  refs[0].replace(file, 'other.md'), '[source:rules/guide.md:1]', refs[0] + ' [source:fake.md:4]']) {
  const result = await run({ review: () => review([{ ...issue, citations: [bad, refs[1]] }]),
   confirm: assert.fail, repair: assert.fail });
  assert.equal(result.status, 'unresolved');
  assert.match(result.failures[0], /검증 실패/);
  assert.deepEqual(result.findings, []);
 }
});

test('weak signals, missing premises and repeated observations stay U even when the quote exists', async t => {
 const { run } = fixture(t);
 for (const item of [{ ...issue, strength: 'weak' }, { ...issue, verdict: 'U' },
  { ...issue, citations: [refs[0]] }, { ...issue, citations: [refs[0], refs[0]] },
  { ...issue, verdict: '잔존', strength: undefined }]) {
  const result = await run({ review: () => review([item]), confirm: assert.fail, repair: assert.fail });
  assert.equal(result.status, 'unresolved');
  assert.equal(result.findings[0].verdict, 'U');
 }
});

test('Neon must independently agree with the same verdict and the sources must remain unchanged', async t => {
 const { run, write } = fixture(t);
 for (const confirm of [() => ({ model: neon, verdicts: ['중복'] }), () => ({ model: helium, verdicts: ['충돌'] }),
  () => { write(normal); return agree(); }]) {
  const result = await run({ review: () => review(), confirm, repair: assert.fail });
  assert.equal(result.status, 'unresolved');
 }
});

test('low, medium, minimal, unreported and substituted models cannot authorize a review', async t => {
 const { run, scope } = fixture(t);
 for (const model of ['gemini-helium-low', 'gemini-helium-minimal', 'gemini-helium-medium', 'gemini-helium']) {
  const config = { ...routing, integrity: { model } };
  await assert.rejects(run({ review: assert.fail }, scope, config), /high/);
  assert.equal((await run({ review: () => ({ model, findings: [] }) })).status, 'unresolved');
 }
 const model = 'gemini-helium-xhigh';
 const result = await run({ review: req => ({ model: req.model, findings: [] }) }, scope, { ...routing, integrity: { model } });
 assert.equal(result.status, 'passed');
 assert.equal((await run({ review: () => ({ model: 'gemini-4-hydrogen-high', findings: [] }) })).status, 'unresolved');
});

test('skip unrelated stages and never dispatch from protected work or outside the workspace', async t => {
 const { run, scope } = fixture(t);
 const adapter = { review: assert.fail };
 fs.writeFileSync(path.join(scope.cwd, 'rules/AGENTS.md'), normal);
 assert.equal((await run(adapter, { ...scope, role: 'plan', changed_files: [], evidence_roots: ['rules'] })).status, 'in_session');
 assert.equal((await run(adapter, { ...scope, changed_files: ['src/x.js'] })).status, 'skipped');
 for (const protectedInput of [{ role: 'security_audit' }, { delegation: 'forbidden' }, { evidence_roots: ['rules'] }]) {
  assert.equal((await run(adapter, { ...scope, ...protectedInput })).status, 'in_session');
 }
 await assert.rejects(run(adapter, { ...scope, changed_files: ['../rules/x.md'] }), /workspace/);
});

test('executeGate checks the active instructions before a review and blocks unverified results', async t => {
 const { cwd } = fixture(t);
 const options = { cwd, instruction_files: [file], modelName: neon };
 const first = await executeGate(routing.roles, 'plan', async model => ({ model, status: 'passed', evidence: ['ok'] }), options);
 assert.equal(first.status, 'refused');
 assert.equal(first.integrity.status, 'review');
 const gate = await executeGate(routing.roles, 'plan', model => ({ model, status: 'passed', evidence: ['ok'] }),
  { ...options, integrity: { review: () => review([]) } });
 assert.equal(gate.status, 'passed');
 assert.equal(gate.integrity.status, 'passed');
});

function cli(cwd, input, env = {}) {
 const result = spawnSync(process.execPath, [script], { cwd, input: JSON.stringify(input),
  encoding: 'utf8', env: { ...process.env, ...env } });
 assert.equal(result.status, 0, result.stderr);
 return JSON.parse(result.stdout);
}

test('local switch disables even an important stage before any file or adapter is needed', t => {
 const { cwd } = fixture(t);
 const config = path.join(cwd, 'switch.json');
 fs.writeFileSync(config, '{"instructionIntegrity":false}');
 const result = cli(cwd, { role: 'plan', instruction_files: ['rules/missing.md'] }, { LAZYNEON_CONFIG: config });
 assert.equal(result.status, 'skipped');
 assert.equal(result.reason, 'disabled');
});

test('offline CLI carries one round through review, independent approval, repair and recheck', t => {
 const { cwd, scope, write } = fixture(t, 'Use legacy exporter\nUse new exporter instead');
 const first = cli(cwd, scope);
 assert.equal(first.status, 'review');
 const stale = { ...issue, verdict: '잔존', citations: ['“legacy exporter” [source:./rules/guide.md:1]', '“new exporter” [source:rules/guide.md:2]'] };
 const confirm = cli(cwd, { state: first.state, response: review([stale]) });
 assert.equal(confirm.status, 'confirm');
 const fix = cli(cwd, { state: confirm.state, response: { model: neon, verdicts: ['잔존'] } });
 assert.equal(fix.status, 'repair');
 write('Use new exporter');
 const next = cli(cwd, { state: fix.state });
 assert.equal(next.request.model, helium);
 assert.equal(next.round, 2);
 assert.equal(cli(cwd, { state: next.state, response: review([]) }).status, 'passed');
});

test('post-tool feedback signals a workflow edit once without storing file names or content', t => {
 const { cwd } = fixture(t);
 const feedback = fileURLToPath(new URL('../scripts/post_tool_feedback.mjs', import.meta.url));
 const hook = (args, edit, extra = {}) => {
  const result = spawnSync(process.execPath, [feedback, ...args], {
   cwd, encoding: 'utf8', input: JSON.stringify({ conversationId: 'check', cwd, toolCall: edit }),
   env: { ...process.env, LAZYNEON_FEEDBACK_DIR: cwd, ...extra },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
 };
 const edit = { name: 'write_file', args: { Path: 'workflows/private.yml', Content: 'private body' } };
 const batch = ['batch', './scripts/markdown_structure_guard.mjs'];
 hook(batch, edit);
 assert.doesNotMatch(fs.readFileSync(path.join(cwd, 'check.jsonl'), 'utf8'), /private/);
 assert.match(hook(['inject']), /instruction-integrity/);
 assert.deepEqual(JSON.parse(hook(['inject'])), {});
 hook(batch, edit, { LAZYNEON_INSTRUCTION_INTEGRITY: 'off' });
 assert.deepEqual(JSON.parse(hook(['inject'])), {});
});

test('a workspace gate discovers active instructions without a change list and refuses stale gate inputs after edits', async t => {
 const { cwd, write } = fixture(t);
 fs.writeFileSync(path.join(cwd, 'AGENTS.md'), normal);
 const options = { cwd, modelName: neon };
 const planned = await executeGate(routing.roles, 'plan', assert.fail, options);
 assert.equal(planned.integrity?.status, 'review');
 let calls = 0;
 const result = await executeGate(routing.roles, 'plan', () => { calls++; }, {
  ...options, changed_files: [file], materials: [{ source: file, text: conflict }],
  integrity: { review: req => review(req.candidates.length ? [issue] : []), confirm: agree, repair: () => write('Save logs') },
 });
 assert.equal(result.reason, 'integrity_reverify');
 assert.equal(calls, 0);
});

test('issuer, evidence and sensitive inputs are direct-session only across the whole task', () => {
 for (const field of ['instruction_files', 'changed_files', 'deleted_files']) {
  for (const name of ['config/issuer.json', 'evidence/rules/a.md']) {
   const result = classifyTask('plan and implement 4 files', { modelName: neon, [field]: [name] });
   assert.equal(result.delegation, 'forbidden');
   assert.equal(result.steps[0].integrity.delegation, 'forbidden');
  }
 }
});

test('a declared deletion rechecks surviving instructions and a missing file cannot silently pass', async t => {
 const { run, scope } = fixture(t);
 const options = { ...scope, changed_files: [], deleted_files: ['skills/old.md'], instruction_files: [file] };
 assert.equal((await run({}, options)).status, 'review');
 await assert.rejects(run({}, { ...scope, changed_files: ['rules/missing.md'] }), /ENOENT/);
});

test('config precheck distinguishes sibling objects but retains duplicate keys on a single line', async t => {
 const { scope, cwd, run } = fixture(t);
 fs.mkdirSync(path.join(cwd, 'config'));
 fs.writeFileSync(path.join(cwd, 'config/a.json'), '{\n  "a": {\n    "on": true\n  },\n  "b": {\n    "on": false\n  },\n  "c": {"k":1,"k":1}\n}');
 const result = await run({}, { ...scope, changed_files: ['config/a.json'] });
 assert.deepEqual(result.request.candidates.map(c => [c.verdict, c.lines[1].line]), [['중복', 8]]);
});

test('a verbatim citation of a JSON or quoted-text line verifies when wrapped in curly quotes', async t => {
 const { scope, cwd, run } = fixture(t, 'Run "npm test" before commit\nNever run "npm test" before commit');
 fs.mkdirSync(path.join(cwd, 'config'));
 fs.writeFileSync(path.join(cwd, 'config/a.json'), '{\n  "deploy": true,\n  "deploy": false\n}');
 for (const citations of [['“"deploy": true,” [source:config/a.json:2]', '“"deploy": false” [source:config/a.json:3]'],
  ['“Run "npm test" before commit” [source:rules/guide.md:1]', '“Never run "npm test" before commit” [source:rules/guide.md:2]']]) {
  let confirmed;
  const result = await run({ review: () => review([{ ...issue, citations }]), confirm: req => { confirmed = req.findings; return agree(); } },
   { ...scope, changed_files: [file, 'config/a.json'] });
  assert.equal(result.status, 'repair', JSON.stringify(result.failures));
  assert.deepEqual(confirmed[0].citations, citations);
 }
 for (const bad of ['“"deploy": maybe” [source:config/a.json:2]', '“"deploy" true” [source:config/a.json:2]']) {
  const result = await run({ review: () => review([{ ...issue, citations: [bad, '“"deploy": false” [source:config/a.json:3]'] }]),
   confirm: assert.fail, repair: assert.fail }, { ...scope, changed_files: ['config/a.json'] });
  assert.equal(result.status, 'unresolved');
  assert.match(result.failures[0], /검증 실패/);
 }
});

test('the three-review cap holds across gate re-executions for the same instruction change', async t => {
 const { cwd } = fixture(t);
 const options = { cwd, instruction_files: [file], modelName: neon, conversationId: 'cap', task: 'edit rules' };
 const rounds = [];
 const integrity = { review: req => { rounds.push(req); return review(); }, confirm: agree };
 const gate = extra => executeGate(routing.roles, 'plan', assert.fail, { ...options, ...extra, integrity });
 // No repair adapter: each execution stops for a manual edit and the parent re-runs the gate.
 for (const [status, round] of [['repair', 1], ['repair', 2], ['human_review', 3], ['human_review', 3]]) {
  const result = await gate();
  assert.equal(result.reason, 'instruction_integrity');
  assert.deepEqual([result.integrity.status, result.integrity.round], [status, round]);
 }
 assert.equal(rounds.length, 3);
 const saved = fs.readdirSync(path.join(cwd, '.lazyneon', 'runs'));
 assert.equal(saved.length, 1);
 const stateFile = path.join(cwd, '.lazyneon', 'runs', saved[0]);
 // The usage guard shares the run file and keeps the counts.
 const { usageGuard } = await import('../scripts/usage_guard.mjs');
 assert.doesNotMatch(String(usageGuard({ cwd, conversationId: 'cap', task: 'edit rules' }).warning), /미확인/);
 const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
 assert.deepEqual([Object.values(state.integrity_rounds), state.replans], [[3], []]);
 assert.equal((await gate()).integrity.status, 'human_review');
 // Another task starts its own count; a pass clears the count for the next change.
 assert.equal((await gate({ task: 'other' })).integrity.round, 1);
 fs.writeFileSync(path.join(cwd, file), normal);
 const clean = { review: () => review([]) };
 assert.equal((await executeGate(routing.roles, 'plan', model => ({ model, status: 'passed', evidence: ['ok'] }),
  { ...options, task: 'other', integrity: clean })).integrity.round, 2);
 fs.writeFileSync(path.join(cwd, file), conflict);
 assert.equal((await gate({ task: 'other' })).integrity.round, 1);
});

test('folders above the workspace root do not make a file an instruction file', async t => {
 const { instructionPath } = await import('../scripts/instruction-policy.mjs');
 const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-parent-'));
 t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
 const cwd = path.join(parent, 'config', 'prompts', 'app');
 fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
 fs.mkdirSync(path.join(cwd, 'rules'));
 const source = path.join(cwd, 'src', 'a.js');
 fs.writeFileSync(source, 'export const a = 1;\n');
 assert.equal(instructionPath(source, cwd), false);
 assert.equal(instructionPath(path.join(cwd, 'rules', 'a.md'), cwd), true);
 assert.equal(instructionPath(path.join(parent, 'config', 'notes.txt'), cwd), false);
 assert.equal(instructionPath(path.join(parent, 'other', 'config', 'x.json'), cwd), true);
 assert.equal(instructionPath(path.join(parent, 'AGENTS.md'), cwd), true);
 const { runIntegrity } = await import('../scripts/instruction-integrity.mjs');
 const result = await runIntegrity({ cwd, role: 'implementation', changed_files: [source], modelName: neon }, { review: assert.fail }, routing);
 assert.deepEqual([result.status, result.reason], ['skipped', 'unrelated']);
 const feedback = fileURLToPath(new URL('../scripts/post_tool_feedback.mjs', import.meta.url));
 const hook = (args, target) => spawnSync(process.execPath, [feedback, ...args], {
  cwd, encoding: 'utf8', env: { ...process.env, LAZYNEON_FEEDBACK_DIR: cwd },
  input: JSON.stringify({ conversationId: 'parent', cwd, toolCall: { name: 'write_file', args: { Path: target, Content: 'x' } } }),
 }).stdout;
 const batch = ['batch', './scripts/markdown_structure_guard.mjs'];
 hook(batch, source);
 assert.doesNotMatch(hook(['inject']), /instruction-integrity/);
 hook(batch, path.join(cwd, 'rules', 'a.md'));
 assert.match(hook(['inject']), /instruction-integrity/);
});
