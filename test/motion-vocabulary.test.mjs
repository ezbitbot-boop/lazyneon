import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
// Instruction-contract checks for the named motion list; they do not measure model behaviour.
const REF = 'skills/frontend/references/design/motion-vocabulary.md';
const doc = read(REF);
const [body, sources = ''] = doc.split('\n## 4. Sources\n');
const FIELDS = ['Looks', 'Use', 'Avoid', 'Timing', 'Reduced motion', 'Build', 'Sources'];
const HOSTS = ['m3.material.io', 'm2.material.io', 'github.com', 'developer.apple.com', 'www.nngroup.com', 'developer.mozilla.org', 'web.dev', 'developer.chrome.com', 'www.w3.org'];
const entries = [...body.matchAll(/^### (\d{2}) (.+?) — (.+)\n([\s\S]*?)(?=\n### |\n## |(?![\s\S]))/gm)]
 .map(([, num, en, ko, text]) => ({num: Number(num), en, ko, text}));
const sourceRows = new Map([...sources.matchAll(/^\| (S\d{2}) \| [^|]+ \| (\S+) \|$/gm)].map(([, id, url]) => [id, url]));

test('motion vocabulary lists 36 numbered patterns with English and Korean names', () => {
 assert.match(doc, /^---\nname: motion-vocabulary\ndescription: "/);
 assert.deepEqual(entries.map(e => e.num), Array.from({length: 36}, (_, i) => i + 1));
 for (const e of entries) assert.match(e.ko, /[\uAC00-\uD7A3]/, `${e.num} needs a Korean name`);
 assert.equal(new Set(entries.map(e => e.en.toLowerCase())).size, 36, 'English names must be unique');
 assert.equal(new Set(entries.map(e => e.ko)).size, 36, 'Korean names must be unique');
});

test('every motion pattern carries look, use, avoid, timing, reduced motion, build, sources', () => {
 for (const e of entries) {
  const fields = [...e.text.matchAll(/^- \*\*(.+?):\*\* (.+)$/gm)].map(([, k, v]) => [k, v.trim()]);
  assert.deepEqual(fields.map(([k]) => k), FIELDS, `${e.num} ${e.en}: fields out of order or missing`);
  for (const [k, v] of fields) assert.ok(v.length > 2, `${e.num} ${e.en}: empty ${k}`);
  const timing = fields.find(([k]) => k === 'Timing')[1];
  assert.match(timing, /\d\s?(ms|s)\b|1:1/, `${e.num} ${e.en}: timing needs a duration or a 1:1 mapping`);
  assert.doesNotMatch(fields.find(([k]) => k === 'Build')[1], /framer-motion|motion\/react|gsap|anime\.js/i, `${e.num} ${e.en}: build hint must not need a motion library`);
 }
});

test('motion sources resolve to cited public guidance and every listed source is used', () => {
 assert.ok(sourceRows.size >= 36, 'source table missing');
 assert.equal(new Set(sourceRows.values()).size, sourceRows.size, 'duplicate source URL');
 for (const [id, url] of sourceRows) {
  const u = new URL(url);
  assert.equal(u.protocol, 'https:', `${id} must be https`);
  assert.ok(HOSTS.includes(u.hostname), `${id} host ${u.hostname} is not an approved public guideline source`);
  if (u.hostname === 'github.com') assert.match(u.pathname, /^\/material-components\//, `${id} GitHub source must be Material`);
 }
 const cited = new Set(body.match(/\bS\d{2}\b/g));
 for (const id of cited) assert.ok(sourceRows.has(id), `cited ${id} is not in the source table`);
 for (const id of sourceRows.keys()) assert.ok(cited.has(id), `${id} is listed but never cited`);
 for (const e of entries) assert.match(e.text, /^- \*\*Sources:\*\* S\d{2}(, S\d{2})*$/m, `${e.num} ${e.en}: sources line`);
});

test('frontend skill routes motion work through the named vocabulary', () => {
 const skill = read('skills/frontend/SKILL.md');
 const route = skill.split('\n').find(line => line.startsWith('| Interaction or motion'));
 assert.ok(route?.includes('references/design/motion-vocabulary.md'), 'Phase 0 motion route must load the vocabulary');
 assert.match(route, /name each motion/);
 assert.match(skill, /\*\*Motion:\*\* name every motion from `references\/design\/motion-vocabulary\.md` before code/);
 for (const file of ['README.md', '_INDEX.md', 'interaction-skill.md']) {
  assert.ok(read(`skills/frontend/references/design/${file}`).includes('motion-vocabulary.md'), `${file} must point to motion-vocabulary.md`);
 }
});
