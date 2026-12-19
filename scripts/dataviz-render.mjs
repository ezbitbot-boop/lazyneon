#!/usr/bin/env node
import {readFileSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {isMainModule} from './is-main.mjs';
import {checkSpec} from './dataviz-check.mjs';
import {themeConfig} from './dataviz/colors.mjs';

const escaped = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
const html = text => String(text).replace(/[&<>"']/g, c => escaped[c]);
const scriptJSON = value => JSON.stringify(value).replace(/</g, '\\u003c');

const bundlePaths = dir => ['vega.min.js', 'vega-lite.min.js'].map(name => join(dir, name));

function chartScripts(dir) {
  const bundles = bundlePaths(dir).map(file => {
    const source = readFileSync(file, 'utf8');
    return '<script>' + source.replace(/<\/script/gi, '<\\/script') + '</script>';
  });
  return [...bundles, `<script>
(async () => {
  const container = document.getElementById('chart');
  try {
    const spec = JSON.parse(document.getElementById('spec').textContent);
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const defaults = dark ? ${scriptJSON(themeConfig(true))} : ${scriptJSON(themeConfig(false))};
    const config = {...defaults, ...spec.config};
    for (const key of Object.keys(defaults)) {
      if (typeof defaults[key] === 'object') config[key] = {...defaults[key], ...spec.config?.[key]};
    }
    const loader = vega.loader();
    loader.load = loader.sanitize = async () => { throw new Error('External resources disabled'); };
    const compiled = vegaLite.compile({...spec, config}).spec;
    const view = new vega.View(vega.parse(compiled), {renderer:'svg', loader});
    await view.initialize(container).runAsync();
  } catch {
    container.textContent = '차트를 그리지 못했습니다. 아래 표에서 값을 확인하세요.';
  }
})();
</script>`].join('\n');
}

function tableMarkup(rows) {
  const counts = new Map();
  let cells = 0;
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      cells++;
    }
  }
  // Once a rectangular table would more than double the number of cells,
  // keep common columns aligned and label each row's remaining values in place.
  const sparse = rows.length * counts.size > 2 * cells;
  const fields = [...counts.keys()].filter(key => !sparse || counts.get(key) === rows.length);
  const valueText = value => html(value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : value);
  const headings = fields.map(key => '<th scope="col">' + html(key) + '</th>').join('') +
    (sparse ? '<th scope="col">추가 열</th>' : '');
  const body = rows.map(row => {
    const values = fields.map(key => '<td>' + valueText(Object.hasOwn(row, key) ? row[key] : null) + '</td>');
    if (sparse) {
      const extras = Object.entries(row).filter(([key]) => counts.get(key) < rows.length);
      values.push('<td><dl>' + extras.map(([key, value]) =>
        '<dt>' + html(key) + '</dt><dd>' + valueText(value) + '</dd>').join('') + '</dl></td>');
    }
    return '<tr>' + values.join('') + '</tr>';
  }).join('\n');
  return '<table><caption>데이터 표</caption><thead><tr>' + headings + '</tr></thead>\n<tbody>' + body + '</tbody></table>';
}

export function renderHTML(spec, vegaDir) {
  const {errors} = checkSpec(spec);
  if (errors.length) throw new Error(errors.map(e => `${e.rule} (${e.field}): ${e.message} ${e.fix}`).join('\n'));
  const {source, unit, period, timezone, aggregation, valueField} = spec.usermeta;
  const titleText = typeof spec.title === 'object' ? spec.title?.text : spec.title;
  const title = (Array.isArray(titleText) ? titleText.join(' ') : titleText) || valueField;
  const rows = spec.data.values;
  const description = spec.description || `${period} (${timezone})의 ${valueField} 값 ${rows.length}개를 ${unit} 단위로 표시한다.`;
  const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; " +
    (vegaDir ? "script-src 'unsafe-inline' 'unsafe-eval'" : "script-src 'none'");
  return `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>${html(title)}</title>
<style>
:root { color-scheme: light dark; font-family: system-ui, sans-serif }
body { max-width: 64rem; margin: auto; padding: 1.25rem; line-height: 1.55; word-break: keep-all }
h1 { line-height: 1.25; font-size: clamp(1.5rem, 4vw, 2.3rem) }
.scroll { overflow-x: auto }
table { border-collapse: collapse; font-variant-numeric: tabular-nums }
caption { text-align: start; font-weight: bold }
td, th { padding: .35rem .75rem; border-bottom: 1px solid currentColor; text-align: start }
</style>
<main>
<h1>${html(title)}</h1>
<p id="description">${html(description)}</p>
<p>출처 ${html(source)} · 단위 ${html(unit)} · 집계 ${html(aggregation)}<br>기간 ${html(period)} (${html(timezone)})</p>
${vegaDir ? '<div class="scroll" id="chart" aria-describedby="description"></div>' : ''}
<div class="scroll" role="region" aria-label="데이터 표" tabindex="0">
${tableMarkup(rows)}</div>
</main>
<script type="application/json" id="spec">${scriptJSON(spec)}</script>
${vegaDir ? chartScripts(vegaDir) : ''}
</html>
`;
}

if (isMainModule(import.meta.url)) {
  try {
    const {positionals, values} = parseArgs({allowPositionals: true, options: {'vega-dir': {type:'string'}}});
    if (positionals.length !== 2) throw new Error('Usage: node scripts/dataviz-render.mjs spec.vl.json output.html [--vega-dir directory]');
    const [input, output] = positionals, dir = values['vega-dir'];
    const dest = statSync(output, {bigint:true, throwIfNoEntry:false});
    if (dest) {
      for (const file of [input, ...(dir ? bundlePaths(dir) : [])]) {
        const src = statSync(file, {bigint:true});
        if (src.dev === dest.dev && src.ino === dest.ino) throw new Error(`Output would overwrite input: ${file}`);
      }
    }
    const spec = JSON.parse(readFileSync(input, 'utf8'));
    writeFileSync(output, renderHTML(spec, dir));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
