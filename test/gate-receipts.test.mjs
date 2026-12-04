import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {executeGate} from '../scripts/classify-task.mjs';

const roles = JSON.parse(fs.readFileSync(new URL('../skills/ulw/references/model-routing.json', import.meta.url))).roles;
function fixture(t) {
 const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-receipts-'));
 t.after(() => fs.rmSync(cwd, {recursive: true, force: true}));
 const worker = {id: 'lint', command: 'lint', exit_code: 0, output: 'clean', log: 'lint.log'};
 const evidence = {id: 'interface', log: 'interface.log'};
 fs.writeFileSync(path.join(cwd, 'report'), 'worker report');
 fs.writeFileSync(path.join(cwd, worker.log), worker.output);
 fs.writeFileSync(path.join(cwd, evidence.log), 'interface changed');
 const worker_report = {status: 'complete', scope: ['module'], artifact: 'report', receipts: [worker], defects: [], unresolved: []};
 const promotion = {reason: 'interface_change', gate: 'final_review', evidence: [{receipt_id: evidence.id}]};
 const calls = [];
 const run = async model => {
  calls.push(model);
  return {model, status: 'passed', evidence: ['checked']};
 };
 const gate = (receipts, overrides) => executeGate(roles, 'final_review', run, {cwd, receipts, worker_report, promotion, ...overrides});
 return {worker, evidence, promotion, gate, calls};
}

test('executeGate promotes by receipt ID alongside a verified worker report', async t => {
 const {worker, evidence, gate, calls} = fixture(t);
 const result = await gate([worker, evidence]);
 assert.equal(result.status, 'passed', result.reason);
 assert.deepEqual(calls, ['gemini-4-neon-xhigh']);
});

test('executeGate keeps path promotion and full worker receipts usable as evidence', async t => {
 const {worker, evidence, promotion, gate, calls} = fixture(t);
 for (const reference of [{path: evidence.log}, {receipt_id: worker.id}]) {
  const result = await gate([worker], {promotion: {...promotion, evidence: [reference]}});
  assert.equal(result.status, 'passed', result.reason);
 }
 assert.deepEqual(calls, ['gemini-4-neon-xhigh', 'gemini-4-neon-xhigh']);
});

test('promotion evidence cannot hide invalid worker checks or duplicate IDs', async t => {
 const {worker, evidence, gate, calls} = fixture(t);
 for (const receipts of [
  [evidence],                                  // Missing worker observation.
  [worker, evidence, {id: 'other', log: worker.log}], // Unreferenced incomplete check.
  [worker, {...evidence, exit_code: 0}],        // Referenced but incomplete execution receipt.
  [worker, {...worker, ...evidence, exit_code: 1}], // Failed parent-only execution.
  [worker, evidence, {...worker, ...evidence}], // Collision between promotion and execution.
  [worker, evidence, evidence],                 // Ambiguous promotion ID.
  [worker, {...evidence, log: 'missing.log'}],
  [worker, {...evidence, log: '.'}],
 ]) {
  const result = await gate(receipts);
  assert.equal(result.reason, 'worker_not_accepted', JSON.stringify(receipts));
 }
 assert.deepEqual(calls, []);
});

test('only evidence cited for an eligible promotion is separate from worker checks', async t => {
 const {worker, evidence, promotion, gate, calls} = fixture(t);
 for (const request of [undefined, {...promotion, gate: 'plan'}, {...promotion, reason: 'unknown'}, {...promotion, evidence: [{path: evidence.log}]}]) {
  const result = await gate([worker, evidence], {promotion: request});
  assert.equal(result.reason, 'worker_not_accepted');
 }
 assert.deepEqual(calls, []);
});
