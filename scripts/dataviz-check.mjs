#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {parseArgs} from 'node:util';
import {isMainModule} from './is-main.mjs';
import {checkRows} from './dataviz/rows.mjs';
import {checkViews} from './dataviz/views.mjs';
import {checkColors} from './dataviz/colors.mjs';
import {parseReference} from './dataviz/reference.mjs';

function scan(value, path, error, warn, literal = false) {
  const url = /(?:[a-z][a-z\d+.\-]*:\/\/|\/\/[^\s/]|\b(?:https?|file|ftp|mailto|javascript|data):|url\s*\()/i;
  if (typeof value === 'string' && url.test(value)) error('offline', path, 'URL in spec.', 'Keep resources, source identifiers and data offline.');
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    const field = path + '.' + key;
    const data = literal || field === 'spec.data.values' || field === 'spec.usermeta';
    if (url.test(key) || (!data && /^(?:url|href|expr|signal|labelExpr|calculate|baseURL)$/i.test(key)) ||
        (['url', 'href', 'link'].includes(key) && typeof child === 'string')) {
      error('offline', field, 'External resource or dynamic expression.', 'Remove resource links and compute fields before export.');
    }
    if (!data) {
      if (key === 'gridWidth' && child > 1 || key === 'gridOpacity' && child > 0.5) warn('grid', field, 'Prominent gridlines.', 'Use thinner or lighter gridlines.');
      if (['shadow', 'gradient', 'cornerRadius', 'cornerRadiusEnd'].includes(key) && child) warn('decoration', field, 'Decorative mark treatment.', 'Check whether the treatment helps the comparison.');
      if (/^(?:opacity|fillOpacity|strokeOpacity|labelOpacity|titleOpacity)$/.test(key) && child !== 1) {
        error('contrast', field, 'Opacity changes the effective color.', 'Use opaque colors for measured marks and labels.');
      }
      if (key === 'style' || key === 'projection' || key === 'domainRaw') error('view', field, 'Unsupported style or projection override.', 'Use explicit mark and axis settings.');
    }
    scan(child, field, error, warn, data);
  }
}

export function checkSpec(spec, reference, {csv = false} = {}) {
  const result = {errors: [], warnings: [], human_check: []};
  const add = list => (rule, field, message, fix) => list.push({rule, field, message, fix});
  const error = add(result.errors), warn = add(result.warnings), human = add(result.human_check);
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    error('spec', 'spec', 'Expected a Vega-Lite object.', 'Provide a JSON unit chart or layered chart.');
    return result;
  }
  scan(spec, 'spec', error, warn);
  checkRows(spec, reference, csv, error, human);
  const views = checkViews(spec, error, warn);
  checkColors(spec, views, error);
  human('layout', 'chart', 'Static checks cannot measure rendered label bounds.', 'Inspect both themes, zoom, Korean labels, partial buckets and the table at the intended size.');
  return result;
}

if (isMainModule(import.meta.url)) {
  let report;
  try {
    const {values, positionals} = parseArgs({allowPositionals: true, options: {reference: {type: 'string'}}});
    if (positionals.length !== 1) throw new Error('Usage: node scripts/dataviz-check.mjs spec.vl.json [--reference table.csv|table.json]');
    const spec = JSON.parse(readFileSync(positionals[0], 'utf8'));
    const ext = values.reference && extname(values.reference).toLowerCase();
    const reference = values.reference === undefined ? undefined : parseReference(readFileSync(values.reference, 'utf8'), ext);
    report = checkSpec(spec, reference, {csv: ext === '.csv'});
  } catch (e) {
    report = {errors: [{rule: 'input', field: 'input', message: e.message, fix: 'Check the arguments and local file contents.'}], warnings: [], human_check: []};
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length) process.exitCode = 1;
}
