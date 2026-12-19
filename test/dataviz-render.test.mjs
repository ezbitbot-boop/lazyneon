import test from 'node:test';
import assert from 'node:assert/strict';
import {linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {checkSpec} from '../scripts/dataviz-check.mjs';
import {renderHTML} from '../scripts/dataviz-render.mjs';

const templates = new URL('../skills/dataviz/templates/', import.meta.url);
const load = name => JSON.parse(readFileSync(new URL(name + '.vl.json', templates), 'utf8'));
const scratch = t => {
  const dir = mkdtempSync(fileURLToPath(new URL('../.dataviz-test-', import.meta.url)));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  return dir;
};
const tableSpec = html => JSON.parse(html.match(/<script type="application\/json" id="spec">([\s\S]*?)<\/script>/)[1]);
const names = ['horizontal-bar', 'frequency-bar', 'histogram', 'scatter', 'heatmap'];
test('five documented templates are present', () => {
  assert.deepEqual(readdirSync(templates).sort(), names.map(n => n + '.vl.json').sort());
});
for (const name of names) test(name + ' passes the checker and preserves its table and description offline', () => {
  const spec = load(name);
  assert.deepEqual(checkSpec(spec).errors, []);
  const page = renderHTML(spec);
  assert.deepEqual(tableSpec(page), spec);
  assert.ok(page.includes(spec.description));
  assert.ok(page.includes(spec.usermeta.source));
  assert.ok(page.includes('scope="col"'));
  assert.equal((page.match(/<tbody>([\s\S]*?)<\/tbody>/)[1].match(/<tr>/g) ?? []).length, spec.data.values.length);
  assert.doesNotMatch(page, /https?:|<script>|<script[^>]+src=|id="chart"/i);
});
test('plain HTML escapes row keys, values and metadata, including script end tags', () => {
  const spec = load('horizontal-bar');
  spec.description = '</script><b>" &';
  spec.data.values[1]['<헤더>'] = spec.description;
  const page = renderHTML(spec);
  assert.ok(page.includes('&lt;/script&gt;&lt;b&gt;&quot; &amp;'));
  assert.ok(page.includes('<th scope="col">&lt;헤더&gt;</th>'));
  assert.equal((page.match(/<script\b/gi) ?? []).length, 1);
  assert.deepEqual(tableSpec(page), spec);
});
test('local bundle path embeds scripts and passes checked theme, data and offline loader to the view', async t => {
  const dir = scratch(t);
  writeFileSync(join(dir, 'vega.min.js'), `const sentinel = '</script>';
    const vega = {loader: () => ({}), parse: compiled => compiled, View: class {
      constructor(spec, options) { seen.spec = spec; seen.options = options; }
      initialize(el) { seen.container = el; return this; }
      runAsync() { seen.ran = true; }
    }};`);
  writeFileSync(join(dir, 'vega-lite.min.js'), 'const vegaLite = {compile: spec => ({spec})};');
  const spec = load('histogram');
  spec.config = {axis:{grid:false}};
  const page = renderHTML(spec, dir);
  assert.doesNotMatch(page, /<script[^>]+src=/i);
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(scripts.length, 3);
  for (const dark of [false, true]) {
    const seen = {}, container = {};
    const context = {seen, matchMedia:() => ({matches:dark}), document:{
      getElementById: id => id === 'chart' ? container : {textContent:JSON.stringify(spec)}
    }};
    for (const script of scripts) await runInNewContext(script, context);
    assert.equal(seen.ran, true);
    assert.equal(seen.spec.config.axis.grid, false);
    assert.equal(seen.spec.config.axis.labelColor, dark ? '#ffffff' : '#111111');
    assert.deepEqual(JSON.parse(JSON.stringify(seen.spec.data)), spec.data);
    assert.equal(seen.container, container);
    assert.equal(seen.options.renderer, 'svg');
    await assert.rejects(seen.options.loader.load('relative.csv'), /disabled/);
  }
});
test('renderer CLI writes the fallback and preserves output on missing bundles or invalid spec', t => {
  const dir = scratch(t), output = join(dir, 'chart.html');
  const file = join(dir, 'input.json'), spec = load('scatter');
  writeFileSync(file, JSON.stringify(spec));
  const cli = fileURLToPath(new URL('../scripts/dataviz-render.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, file, output, ...args], {encoding:'utf8'});
  const ok = run();
  assert.equal(ok.status, 0, ok.stderr);
  const page = readFileSync(output, 'utf8');
  assert.deepEqual(tableSpec(page), spec);
  assert.doesNotMatch(page, /https?:\/\//i);
  const missing = run('--vega-dir', dir);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /vega.min.js/);
  spec.usermeta.source = 'https://example.invalid';
  writeFileSync(file, JSON.stringify(spec));
  const blocked = run();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /offline/);
  assert.equal(readFileSync(output, 'utf8'), page);
});

test('HTML export preserves the input spec and local bundles even through hard links', t => {
  const dir = scratch(t), file = join(dir, 'input.json'), alias = join(dir, 'alias.html');
  const cli = fileURLToPath(new URL('../scripts/dataviz-render.mjs', import.meta.url));
  const source = JSON.stringify(load('scatter'));
  writeFileSync(file, source);
  linkSync(file, alias);
  const bundles = ['vega.min.js', 'vega-lite.min.js'].map(name => join(dir, name));
  for (const bundle of bundles) writeFileSync(bundle, '// local bundle');
  for (const output of [file, alias, ...bundles]) {
    const options = bundles.includes(output) ? ['--vega-dir', dir] : [];
    const res = spawnSync(process.execPath, [cli, file, output, ...options], {encoding:'utf8'});
    assert.equal(res.status, 1, output);
    assert.match(res.stderr, /output.*input/i);
    assert.equal(readFileSync(file, 'utf8'), source);
    for (const bundle of bundles) assert.equal(readFileSync(bundle, 'utf8'), '// local bundle');
  }
});

test('sparse rows retain every original value without a quadratic HTML table', () => {
  const spec = load('horizontal-bar');
  spec.data.values = Array.from({length:250}, (_, i) => ({
    화단:'row-' + i, 발아:i, 상태:'observed', ['note<' + i + '>']:'extra&' + i
  }));
  const page = renderHTML(spec);
  assert.deepEqual(tableSpec(page), spec);
  const table = page.match(/<table>[\s\S]*?<\/table>/)[0];
  assert.equal((table.match(/<tr>/g) ?? []).length, 251);
  assert.ok((table.match(/<td>/g) ?? []).length <= 5 * spec.data.values.length);
  for (let i = 0; i < spec.data.values.length; i++) {
    assert.ok(table.includes('note&lt;' + i + '&gt;'));
    assert.ok(table.includes('extra&amp;' + i));
  }
});
