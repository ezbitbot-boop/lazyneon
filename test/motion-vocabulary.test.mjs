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

const pattern = n => entries.find(e => e.num === n).text;
const field = (n, name) => pattern(n).split('\n').find(line => line.startsWith(`- **${name}:**`));

test('tooltip description and progress value have separately named controls', () => {
 const tooltip = field(24, 'Build');
 const button = tooltip.match(/<button\b[^>]*>/)?.[0] ?? '';
 assert.match(button, /aria-label="[^"]+"/);
 const id = button.match(/aria-describedby="([^"]+)"/)?.[1];
 assert.ok(id && tooltip.includes(`id="${id}"`) && tooltip.includes('role="tooltip"'));
 const progress = field(3, 'Build');
 const progressId = progress.match(/<progress id="([^"]+)"/)?.[1];
 assert.ok(progressId && progress.includes(`<label for="${progressId}">`));
});

test('drawer focus policy distinguishes modal and nonmodal surfaces', () => {
 const build = field(23, 'Build');
 assert.match(build, /showModal\(\)/);
 assert.match(build, /Escape.*focus.*trigger/i);
 assert.match(build, /popover.*normal Tab order/i);
});

test('loading decoration can stop while its status remains readable', () => {
 const policy = body.split('\n').find(line => line.startsWith('4. **Every pattern'));
 assert.match(policy, /automatically.*(5|five) seconds.*other content/i);
 assert.match(policy, /pause.*stop.*hide/i);
 assert.match(policy, /essential/i);
 assert.match(field(2, 'Reduced motion'), /static.*Loading/i);
 assert.doesNotMatch(field(2, 'Reduced motion'), /slow the rotation|opacity pulse/i);
});

test('scroll progress scales only in the no-preference media query', () => {
 assert.match(field(33, 'Reduced motion'), /percentage|section number/i);
 assert.match(field(33, 'Build'), /@media\s*\(prefers-reduced-motion:\s*no-preference\).*animation-timeline:scroll/);
});

test('modal build selects the stated duration and easing for both directions', () => {
 const build = field(21, 'Build');
 assert.match(build, /dialog\s*\{[^}]*transition-duration:\s*175ms[^}]*transition-timing-function:\s*cubic-bezier\(0\.3,\s*0,\s*0\.8,\s*0\.15\)/);
 assert.match(build, /dialog\[open\]\s*\{[^}]*transition-duration:\s*250ms[^}]*transition-timing-function:\s*cubic-bezier\(0\.05,\s*0\.7,\s*0\.1,\s*1\)/);
});
