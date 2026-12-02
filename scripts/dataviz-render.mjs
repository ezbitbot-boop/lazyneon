#!/usr/bin/env node
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {isMainModule} from './is-main.mjs';
import {checkSpec} from './dataviz-check.mjs';
import {themeConfig} from './dataviz/colors.mjs';

const escaped = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
const html = text => String(text).replace(/[&<>"']/g, c => escaped[c]);
const scriptJSON = value => JSON.stringify(value).replace(/</g, '\\u003c');

function chartScripts(dir) {
  const bundles = ['vega.min.js', 'vega-lite.min.js'].map(name => {
    const source = readFileSync(join(dir, name), 'utf8');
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

export function renderHTML(spec, vegaDir) {
  const {errors} = checkSpec(spec);
  if (errors.length) throw new Error(errors.map(e => `${e.rule} (${e.field}): ${e.message} ${e.fix}`).join('\n'));
  const {source, unit, period, timezone, aggregation, valueField} = spec.usermeta;
  const titleText = typeof spec.title === 'object' ? spec.title?.text : spec.title;
  const title = (Array.isArray(titleText) ? titleText.join(' ') : titleText) || valueField;
  const rows = spec.data.values;
  const description = spec.description || `${period} (${timezone})의 ${valueField} 값 ${rows.length}개를 ${unit} 단위로 표시한다.`;
  const fields = [...new Set(rows.flatMap(Object.keys))];
  const headings = fields.map(k => '<th scope="col">' + html(k) + '</th>').join('');
  const body = rows.map(row => '<tr>' + fields.map(k => {
    const value = Object.hasOwn(row, k) ? row[k] : null;
    return '<td>' + html(value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : value) + '</td>';
  }).join('') + '</tr>').join('\n');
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
<table><caption>데이터 표</caption><thead><tr>${headings}</tr></thead>
<tbody>${body}</tbody></table></div>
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
    const spec = JSON.parse(readFileSync(positionals[0], 'utf8'));
    writeFileSync(positionals[1], renderHTML(spec, values['vega-dir']));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
