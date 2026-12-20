import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { protectedMaterials } from './protected-materials.mjs';

export const GATE_ROLES = Object.freeze(['plan', 'final_review', 'security_audit', 'forensic_verdict', 'pii_inject_docfmt', 'verdict_review']);
export const loadRouting = () => JSON.parse(fs.readFileSync(new URL('../skills/ulw/references/model-routing.json', import.meta.url), 'utf8'));

// Relative to the workspace root, folders above it become `..` and say nothing about a file.
export function instructionPath(file, root) {
 if (typeof file !== 'string') return false;
 let name = file;
 if (typeof root === 'string') {
  const rel = path.relative(root, path.resolve(root, file));
  if (rel && !path.isAbsolute(rel)) name = rel;
 }
 name = name.replaceAll('\\', '/');
 return /(?:^|\/)(?:(?:AGENTS|GEMINI|CLAUDE|SKILL|bible|instructions?|workflow|playbook)\.md|hooks\.json|plugin\.json)$/i.test(name)
  || /(?:^|\/)(?:rules|skills|playbooks?|config|workflows?|commands|prompts|instructions)\/.+/i.test(name);
}

export function integrityPlan(options, routing) {
 const { role, changed_files = [], deleted_files = [], delegation } = options;
 if (!GATE_ROLES.includes(role) && role !== 'worker_verification'
  && !changed_files.some(f => instructionPath(f, options.cwd)) && !deleted_files.some(f => instructionPath(f, options.cwd))) return null;
 const inputs = options.evidence_roots?.length ? { ...options, instruction_files: activeInstructions(options) } : options;
 if (delegation === 'forbidden' || protectedMaterials(options.task ?? options.prompt ?? '', inputs, [role])) {
  return { status: 'in_session', delegation: 'forbidden' };
 }
 const model = routing.integrity?.model;
 if (typeof model !== 'string' || !/^[\w.-]+-(?:high|xhigh)$/.test(model)) throw Error('integrity model requires high or xhigh');
 return { status: 'pending', model };
}

// Unscoped library callers do not imply permission to read the launcher's directory.
export function activeInstructions({ cwd, instruction_files, changed_files = [], deleted_files = [] }) {
 const common = ['AGENTS.md', 'GEMINI.md', 'CLAUDE.md', 'bible.md', 'rules/AGENTS.md', '.github/copilot-instructions.md'];
 const active = instruction_files ?? (cwd ? common.filter(name => fs.existsSync(path.resolve(cwd, name))) : []);
 return [...new Set([...active, ...changed_files.filter(f => instructionPath(f, cwd))])].filter(name => !deleted_files.includes(name));
}

// Read only explicitly scoped text. A model-supplied citation never opens a file.
export function instructionSources(cwd, files) {
 const root = fs.realpathSync(cwd);
 const documents = new Map();
 for (const name of files) {
  const file = path.relative(cwd, path.resolve(cwd, name)).split(path.sep).join('/');
  if (!file || /^(?:\.\.(?:\/|$)|\/)|[\r\n\]:\\]/.test(file)) throw Error('instruction file outside workspace or invalid path');
  if (documents.has(file)) continue;
  const full = path.resolve(root, file);
  if (fs.realpathSync(full) !== full || !fs.statSync(full).isFile()) throw Error('expected regular workspace file without symlinks');
  const text = fs.readFileSync(full, 'utf8');
  if (text.includes('\0')) throw Error('expected text instructions');
  documents.set(file, text);
 }
 const digest = createHash('sha256').update(JSON.stringify([...documents])).digest('hex');
 return { documents, digest };
}

// Hints only. The same key can be intentional in two scopes, and an exception can reverse a rule.
function directive(text) {
 const en = /^(must not|do not|never|always|must|require|forbid|allow|deny)\s+(.+)$/i.exec(text);
 if (en) return [en[2], /^(must not|do not|never|forbid|deny)$/i.test(en[1])];
 const ko = /^(.+?)\s*(금지|필수|허용|하지 않는다|한다|해야 한다)$/.exec(text);
 if (ko) return [ko[1], /금지|하지 않는다/.test(ko[2])];
 if (/^(true|false|on|off|required|forbidden|allowed|denied)$/i.test(text)) return ['', /^(false|off|forbidden|denied)$/i.test(text)];
}

// JSON.parse alone loses duplicate keys. Retain physical lines and scope each key to its object.
function* jsonRules(file, text) {
 const parents = [];
 let pending, object = 0;
 for (const [i, line] of text.split(/\r?\n/).entries()) {
  for (const [token, string, colon] of line.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?|[{}\[]|\b(?:true|false|null)\b|-?\d[\d.eE+-]*/g)) {
   if (colon) {
    const key = parents.length > 1 ? JSON.stringify([file, parents.at(-1), string]) : string;
    pending = { line: i + 1, key };
   } else {
    if (pending) yield { ...pending, value: string ?? token };
    if (token === '{') parents.push(++object);
    else if (token === '}') parents.pop();
    pending = undefined;
   }
  }
 }
}

function* rules(file, text) {
 if (/\.json$/i.test(file)) return yield* jsonRules(file, text);
 let fence;
 for (const [i, raw] of text.split(/\r?\n/).entries()) {
  const marker = /^\s*(```|~~~)/.exec(raw)?.[1];
  if (marker) { fence = fence === marker ? null : fence ?? marker; continue; }
  if (fence) continue;
  const line = raw.trim().replace(/^[-*+]\s+/, '').replace(/[.,。]$/, '');
  const pair = /^(?:["`]?([\p{L}\d_.-]+)["`]?\s*[:=]|\[([\p{L}\d_.-]+)\])\s*(.+)$/u.exec(line);
  yield { line: i + 1, key: pair?.[1] ?? pair?.[2], value: (pair?.[3] ?? line).replace(/^"(.*)"$/, '$1') };
 }
}

export function precheck(documents) {
 const keys = new Map(), actions = new Map(), candidates = [];
 for (const [file, text] of documents) {
  for (const { line, key, value } of rules(file, text)) {
   const here = { file, line };
   const rule = directive(value);
   const subject = rule && (rule[0] ? 'action:' + rule[0].trim().toLowerCase() : 'key:' + key);
   const previous = actions.get(subject);
   if (previous && previous.negative !== rule[1]) {
    candidates.push({ verdict: '충돌', lines: [previous.here, here] });
   } else if (key && keys.has(key)) {
    candidates.push({ verdict: '중복', lines: [keys.get(key), here] });
   }
   if (key) keys.set(key, here);
   if (rule && (key || rule[0])) actions.set(subject, { negative: rule[1], here });
  }
 }
 return candidates;
}
