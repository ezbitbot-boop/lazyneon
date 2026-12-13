import {pluginProvenance} from './provenance.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {artifact} from './handoff-contract.mjs';
import {isMainModule} from './is-main.mjs';
const failedSummary=/\b[1-9][\d,]*\s+(?:failed|failures)\b|\bfail(?:ed|ures)?\s*[:=]?\s*[1-9]\d*/i;
// Parent supplies independently observed execution receipts. Worker prose cannot certify itself.
export function acceptWorker(report,{cwd=process.cwd(),receipts=[]}={}) {
 for (const key of ['scope','unresolved','receipts','defects']) if (!Array.isArray(report[key])) throw Error(`${key} required`);
 if (!['complete','partial','unknown','failed'].includes(report.status)) throw Error('status required');
 if (!report.scope.length||!report.artifact) throw Error('scope and full report artifact required');
 const full=artifact(report.artifact,cwd);
 const batch=Array.isArray(receipts) ? receipts : null;
 const validReceipt=r=> {
  if(!r||typeof r.id!=='string'||!r.id.trim()||typeof r.command!=='string'||!r.command.trim()||!Number.isInteger(r.exit_code)||typeof r.output!=='string'||typeof r.log!=='string') return false;
  try {return fs.statSync(path.resolve(cwd,r.log)).isFile();} catch {return false;}
 };
 const matchesLog=r=>{
  try {
   const fd=fs.openSync(path.resolve(cwd,r.log),fs.constants.O_RDONLY|(fs.constants.O_NONBLOCK??0));
   try {
    return fs.fstatSync(fd).isFile()&&fs.readFileSync(fd,'utf8')===r.output;
   } finally {
    fs.closeSync(fd);
   }
  } catch {return false;}
 };
 const observed=new Map();
 const receipt_errors=batch ? [] : [{source:'parent',id:null,reason:'invalid_batch'}];
 let failed=false;
 for(const r of batch??[]) {
  const id=typeof r?.id==='string' ? r.id : null;
  if(observed.has(id)) {
   observed.set(id,null);
   receipt_errors.push({source:'parent',id,reason:'duplicate_id'});
  } else if(!validReceipt(r)) {
   if(id!==null) observed.set(id,null);
   receipt_errors.push({source:'parent',id,reason:'invalid_receipt_or_log'});
  } else {
   observed.set(id,r);
   failed ||= r.exit_code!==0;
  }
 }
 const claimed=new Set(),confirmed=new Map(),unconfirmed=[];
 for(const local of report.receipts) {
  const id=local?.id;
  if(typeof id==='string') {
   if(claimed.has(id)) {
    confirmed.delete(id);
    receipt_errors.push({source:'worker',id,reason:'duplicate_id'});
    continue;
   }
   claimed.add(id);
  }
  const r=observed.get(id);
  if(r&&local.command===r.command&&local.exit_code===r.exit_code&&local.output===r.output&&matchesLog(r)) {
   confirmed.set(id,r);
   failed ||= r.output.split(/[\r\n\u2028\u2029]+/).some(line=>failedSummary.test(line));
  } else unconfirmed.push(id??null);
 }
 const adopted=[],rejected=[];
 for (const d of report.defects) {
  const receipt=confirmed.get(d.receipt_id);
  const reproduced=receipt&&typeof d.input==='string'&&typeof d.expected==='string'&&typeof d.actual==='string'
   &&d.expected!==d.actual&&receipt.output.includes(d.actual)&&matchesLog(receipt);
  (reproduced?adopted:rejected).push(d.id);
 }
 return {plugin:pluginProvenance(),status:report.status,scope:report.scope,evidence:batch??[],unresolved:report.unresolved,artifact:full,adopted,rejected,unconfirmed,receipt_errors,
  acceptance:receipt_errors.length||rejected.length||unconfirmed.length||!confirmed.size?'needs_reproduction':failed||report.unresolved.length||report.status!=='complete'?'partial':'reviewed'};
}
if(isMainModule(import.meta.url)) {
 try {
  const [report,receiptFile]=process.argv.slice(2);
  const result=acceptWorker(JSON.parse(fs.readFileSync(report,'utf8')),{receipts:JSON.parse(fs.readFileSync(receiptFile,'utf8'))});
  console.log(JSON.stringify(result,null,2));
  if(result.acceptance!=='reviewed') process.exitCode=1;
 } catch(e) {console.error(e.message);process.exitCode=1;}
}
