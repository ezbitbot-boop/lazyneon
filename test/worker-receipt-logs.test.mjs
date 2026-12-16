import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {acceptWorker} from '../scripts/worker-contract.mjs';

function fixture(t) {
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'neon-worker-logs-'));
 t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 fs.writeFileSync(path.join(cwd,'report'),'implementation report');
 const lint={id:'lint',command:'lint',exit_code:0,output:'lint passed',log:'lint.log'};
 fs.writeFileSync(path.join(cwd,lint.log),lint.output);
 const report={status:'complete',scope:['a'],unresolved:[],defects:[],artifact:'report',receipts:[lint]};
 return {cwd,lint,report};
}

test('the worker CLI refuses a parent-only log that is a named pipe', {skip:process.platform==='win32'}, t=>{
 const {cwd,lint,report}=fixture(t);
 assert.equal(spawnSync('mkfifo',[path.join(cwd,'test.log')]).status,0);
 const receipt={id:'tests',command:'tests',exit_code:0,output:'tests passed',log:'test.log'};
 fs.writeFileSync(path.join(cwd,'report.json'),JSON.stringify(report));
 fs.writeFileSync(path.join(cwd,'parent.json'),JSON.stringify([lint,receipt]));
 const cli=fileURLToPath(new URL('../scripts/worker-contract.mjs',import.meta.url));
 const result=spawnSync(process.execPath,[cli,'report.json','parent.json'],{cwd,encoding:'utf8',timeout:3000});
 assert.equal(result.status,1,result.error?.message || result.stdout);
 assert.deepEqual(JSON.parse(result.stdout).receipt_errors,[{source:'parent',id:'tests',reason:'invalid_receipt_or_log'}]);
});

test('worker defect adoption rechecks a log replaced during parent batch validation', t=>{
 const {cwd,lint,report}=fixture(t);
 const receipt={id:'results',command:'results',exit_code:0,output:'result: denied',log:'result.log'};
 const log=path.join(cwd,receipt.log);
 fs.writeFileSync(log,receipt.output);
 const get=fs.readFileSync;
 t.mock.method(fs,'readFileSync',(...args)=>{
  const output=get(...args);
  if(output===lint.output) fs.writeFileSync(log,'different result');
  return output;
 });
 const result=acceptWorker({...report,receipts:[receipt,lint],
  defects:[{id:'d',receipt_id:receipt.id,input:'reference',expected:'allowed',actual:'denied'}],
 },{cwd,receipts:[receipt,lint]});
 assert.equal(result.acceptance,'needs_reproduction');
 assert.deepEqual(result.rejected,['d']);
});

test('worker acceptance compares claimed logs in claim order', t=>{
 const {cwd,lint,report}=fixture(t);
 const receipt={id:'results',command:'results',exit_code:0,output:'result ok',log:'result.log'};
 const log=path.join(cwd,receipt.log);
 fs.writeFileSync(log,receipt.output);
 const get=fs.readFileSync;
 t.mock.method(fs,'readFileSync',(...args)=>{
  const output=get(...args);
  if(output===lint.output) fs.writeFileSync(log,'replaced');
  return output;
 });
 const result=acceptWorker({...report,receipts:[lint,receipt]},{cwd,receipts:[receipt,lint]});
 assert.equal(result.acceptance,'needs_reproduction');
 assert.deepEqual(result.unconfirmed,['results']);
});

test('parent-only logs are not opened for content comparison', t=>{
 const {cwd,lint,report}=fixture(t);
 const extra={id:'extra',command:'extra',exit_code:0,output:'expected output',log:'extra.log'};
 fs.writeFileSync(path.join(cwd,extra.log),'not worker evidence');
 const result=acceptWorker(report,{cwd,receipts:[lint,extra]});
 assert.equal(result.acceptance,'reviewed');
});

test('an unusable cwd for a relative log preserves the handoff', t=>{
 const {cwd,lint,report}=fixture(t);
 const result=acceptWorker({...report,artifact:path.join(cwd,report.artifact),unresolved:['follow up']},
  {cwd:null,receipts:[lint]});
 assert.equal(result.acceptance,'needs_reproduction');
 assert.deepEqual(result.unresolved,['follow up']);
 assert.deepEqual(result.receipt_errors,[{source:'parent',id:'lint',reason:'invalid_receipt_or_log'}]);
});

test('matched worker failure counts must come from the same summary line', t=>{
 const {cwd,lint,report}=fixture(t);
 for(const [output,expected] of [
  ['Passed: 12\nFailures: 0','reviewed'],
  ['Passed: 12\r\nFailures: 0','reviewed'],
  ['0 failed\n12 passed','reviewed'],
  ['Passed: 12\nFailures: 2','partial'],
  ['12 passed\n2 failed','partial'],
 ]){
  const receipt={...lint,output};
  fs.writeFileSync(path.join(cwd,receipt.log),output);
  const result=acceptWorker({...report,receipts:[receipt]},{cwd,receipts:[receipt]});
  assert.equal(result.acceptance,expected,output);
 }
});
