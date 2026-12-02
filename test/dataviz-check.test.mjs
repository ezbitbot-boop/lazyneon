import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkSpec} from '../scripts/dataviz-check.mjs';
import {parseReference} from '../scripts/dataviz/reference.mjs';

function chart() {
  return {
    usermeta: {source: 'Synthetic counts', unit: 'count', aggregation: 'sum per bucket',
      period: '2024-01', timezone: 'UTC', bucketFields: ['bucket'], valueField: 'count', statusField: 'status'},
    data: {values: [{bucket: 'A', status: 'observed', count: 0}, {bucket: 'B', status: 'partial', count: 5},
      {bucket: 'C', status: 'missing', count: null}, {bucket: 'D', status: 'parse-error', count: null}]},
    mark: 'bar', encoding: {x: {field: 'count', type: 'quantitative'}, y: {field: 'bucket', type: 'nominal'}}
  };
}
const codes = report => report.errors.map(e => e.rule);
test('all four coverage cases reconcile independently, including split reference totals', () => {
  const spec = chart();
  const reference = structuredClone(spec.data.values);
  reference[1].count = 2;
  reference.push({bucket: 'B', status: 'partial', count: 3});
  assert.deepEqual(checkSpec(spec, reference).errors, []);
  for (const edit of [r => {r[1].count++;}, r => {r[2].status = 'parse-error';}, r => {r.shift();},
    r => {r.push({bucket:'E', status:'observed', count:0});}]) {
    const broken = structuredClone(reference);
    edit(broken);
    assert.ok(codes(checkSpec(spec, broken)).includes('reference-total'));
  }
});

for (const [name, rule, edit] of [
  ...['source','unit','aggregation','period','timezone'].map(k => ['missing ' + k, 'metadata', s => delete s.usermeta[k]]),
  ['truncated bar', 'bar-zero', s => {s.encoding.x.scale = {domain:[1, 6]};}],
  ['bar with disabled zero', 'bar-zero', s => {s.encoding.x.scale = {zero:false};}],
  ['negative-only bar bounds', 'bar-zero', s => {s.encoding.x.scale = {domainMax:-1};}],
  ['nonpositive log', 'log', s => {s.mark = 'point'; s.encoding.x.scale = {type:'log'};}],
  ['independent layered axes', 'dual-axis', s => {s.layer = [{mark:'bar'}, {mark:'point'}]; delete s.mark; s.resolve = {scale:{y:'independent'}};}],
  ['3D mark', 'mark', s => {s.mark = {type:'bar', depth:12};}],
  ['color without redundant channel', 'color-only', s => {s.encoding.color = {field:'status',type:'nominal',scale:{range:['#0072b2']}};}],
  ['missing as zero', 'status', s => {s.data.values[2].count = 0;}],
  ['partial without subtotal', 'status', s => {s.data.values[1].count = null;}],
  ['unknown status', 'status', s => {s.data.values[0].status = 'unknown';}],
  ['ambiguous percent', 'denominator', s => {s.usermeta.unit = '%';}],
  ['low label contrast in light theme', 'contrast', s => {s.config = {axis:{labelColor:'#eeeeee'}};}],
  ['low label contrast in dark theme', 'contrast', s => {s.encoding.y.axis = {labelColor:'#222222'};}],
  ['low mark contrast', 'contrast', s => {s.mark = {type:'bar', color:'#ffffff'};}],
  ['remote data', 'offline', s => {s.data = {url:'rows.csv'};}],
  ['image resource', 'offline', s => {s.mark = 'image'; s.encoding.url = {value:'image.png'};}],
  ['remote font', 'offline', s => {s.config = {font:'url(//example.invalid/font)'};}],
  ['URL in metadata', 'offline', s => {s.usermeta.notes = ['see https://example.invalid/source'];}],
  ['URL in inline data', 'offline', s => {s.data.values[0].bucket = '//example.invalid/a';}],
  ['transformed display table', 'view', s => {s.transform = [{filter:'datum.count > 1'}];}]
]) test(name, () => {
  const spec = chart();
  edit(spec);
  const report = checkSpec(spec);
  assert.ok(codes(report).includes(rule), JSON.stringify(report));
  for (const item of Object.values(report).flat()) assert.deepEqual(Object.keys(item), ['rule', 'field', 'message', 'fix']);
});

test('half-open pre-binned histogram checks overlap and exact boundary membership', () => {
  const spec = chart();
  Object.assign(spec.usermeta, {bucketFields:['lo'], bin:{start:'lo', end:'hi', closure:'[)', sampleField:'reading'}});
  spec.data.values = [0, 10].map(lo => ({lo, hi:lo+10, count:1, status:'observed'}));
  spec.encoding = {x:{field:'lo', type:'quantitative', bin:'binned'}, x2:{field:'hi'}, y:{field:'count', type:'quantitative'}};
  const ref = spec.data.values.map(r => ({...r, reading:r.lo}));
  assert.deepEqual(checkSpec(spec, ref).errors, []);
  ref[0].reading = 10;
  assert.ok(codes(checkSpec(spec, ref)).includes('bin'));
  spec.data.values[0].hi = 11;
  assert.ok(codes(checkSpec(spec)).includes('bin'));
  spec.usermeta.bin.closure = '[]';
  assert.ok(codes(checkSpec(spec)).includes('bin'));
});

test('ratio reconciliation checks both components even when displayed percentages match', () => {
  const spec = chart(), row = {bucket:'A', count:75, status:'observed', ok:3, total:4};
  Object.assign(spec.usermeta, {unit:'%', ratio:{numerator:'ok', denominator:'total', factor:100}});
  spec.data.values = [row];
  const ref = [{...row, count:100, ok:1, total:1}, {...row, count:200/3, ok:2, total:3}];
  assert.deepEqual(checkSpec(spec, ref).errors, []);
  assert.ok(codes(checkSpec(spec, [{...row, ok:6, total:8}])).includes('reference-total'));
  for (const total of [0, -1, 2, null]) assert.ok(codes(checkSpec({...spec, data:{values:[{...row,total}]}})).includes('denominator'));
});

test('density and decoration warnings do not block export', () => {
  const spec = chart();
  spec.data.values = Array.from({length:13}, (_, i) => ({bucket:String(i), status:'observed', count:i}));
  spec.encoding.x.axis = {tickCount:15, gridWidth:3};
  spec.mark = {type:'bar', cornerRadiusEnd:3};
  const report = checkSpec(spec);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(new Set(report.warnings.map(w => w.rule)), new Set(['categories', 'ticks', 'grid', 'decoration']));
});

test('CLI accepts quoted CSV and JSON, emits structured errors and exits 1 on bad input', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dataviz-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const spec = chart();
  spec.data.values[0].bucket = 'A, "first"\nrow';
  const file = join(dir, 'chart.json');
  writeFileSync(file, JSON.stringify(spec));
  const cli = fileURLToPath(new URL('../scripts/dataviz-check.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, file, ...args], {encoding:'utf8'});
  for (const [ext, data] of [['json', JSON.stringify(spec.data.values)], ['csv', '\uFEFFbucket,count,status\r\n"A, ""first""\nrow",0,observed\r\nB,5,partial\r\nC,,missing\r\nD,,parse-error\r\n']]) {
    const ref = join(dir, 'reference.' + ext);
    writeFileSync(ref, data);
    const result = run('--reference', ref);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).errors, []);
  }
  assert.throws(() => parseReference('a,b\n1,"oops', '.csv'), /Unclosed/);
  assert.throws(() => parseReference('a,b\n1', '.csv'), /number of fields/);
  for (const content of ['{', JSON.stringify({...spec, mark:'image'})]) {
    writeFileSync(file, content);
    const result = run();
    assert.equal(result.status, 1);
    assert.ok(JSON.parse(result.stdout).errors.length);
  }
});

test('UTC frequency buckets assign midnight to the next day', () => {
  const spec = chart();
  const day = n => '2024-01-0' + n + 'T00:00:00Z';
  Object.assign(spec.usermeta, {bucketFields:['start'], bin:{start:'start', end:'end', closure:'[)', sampleField:'instant'}});
  spec.data.values = [1, 2].map(n => ({start:day(n), end:day(n+1), count:n, status:'observed'}));
  spec.encoding.y = {field:'start', type:'temporal'};
  spec.encoding.y2 = {field:'end'};
  const ref = spec.data.values.map(row => ({...row, instant:row.start}));
  assert.deepEqual(checkSpec(spec, ref).errors, []);
  ref[0].instant = day(2);
  assert.ok(codes(checkSpec(spec, ref)).includes('bin'));
});

test('reference totals preserve a one-count difference in a large integer bucket', () => {
  const spec = chart();
  spec.data.values[1].count = 10 ** 15;
  const reference = structuredClone(spec.data.values);
  reference[1].count++;
  assert.ok(codes(checkSpec(spec, reference)).includes('reference-total'));
});

test('only channels rendered by the mark can repeat a color field', () => {
  const spec = chart();
  spec.encoding.color = {type:'nominal', field:'status', scale:{range:['#0072b2']}};
  spec.encoding.shape = {type:'nominal', field:'status'};
  assert.ok(codes(checkSpec(spec)).includes('color-only'));
  spec.mark = 'point';
  assert.deepEqual(checkSpec(spec).errors, []);
});

test('the bar length and bin edge must use the columns that were reconciled', () => {
  const spec = chart();
  for (const row of spec.data.values) row.other = 100;
  spec.layer = [{mark:'bar', encoding:{x:{field:'other', type:'quantitative'}}}, {mark:'text', encoding:{text:{field:'count'}}}];
  delete spec.mark;
  assert.ok(codes(checkSpec(spec)).includes('value-field'));

  const frequency = JSON.parse(readFileSync(new URL('../skills/dataviz/templates/frequency-bar.vl.json', import.meta.url)));
  frequency.layer[0].encoding.x2.field = frequency.usermeta.bin.start;
  assert.ok(codes(checkSpec(frequency)).includes('bin'));
});

test('raw chart and CSV counts one apart beyond the safe range cannot reconcile', () => {
  const spec = chart();
  spec.data.values = JSON.parse('[{"bucket":"A","count":9007199254740992,"status":"observed"}]');
  const ref = parseReference('bucket,count,status\nA,9007199254740993,observed', '.csv');
  assert.ok(checkSpec(spec, ref, {csv:true}).errors.length);
  // A JSON reader can round either spelling before checkSpec receives the number.
  assert.ok(checkSpec(spec).errors.length);
});

test('split integer totals retain the low digit across cancellation', () => {
  const spec = chart();
  spec.data.values = [{bucket:'A', count:1, status:'observed'}];
  const ref = parseReference('bucket,count,status\nA,9007199254740993,observed\nA,-9007199254740992,observed', '.csv');
  assert.deepEqual(checkSpec(spec, ref, {csv:true}).errors, []);
  spec.data.values[0].count = 0;
  assert.ok(codes(checkSpec(spec, ref, {csv:true})).includes('reference-total'));

  const row = spec.data.values[0], max = Number.MAX_SAFE_INTEGER;
  const parts = [max, 2, -max, -1].map(count => ({...row, count}));
  assert.ok(codes(checkSpec(spec, parts)).includes('reference-total'));
  row.count = 1;
  assert.deepEqual(checkSpec(spec, parts).errors, []);
});

test('unsafe JSON ratio components cannot certify identical percentages', () => {
  const spec = chart();
  spec.usermeta.ratio = {numerator:'ok', denominator:'total', factor:100};
  spec.data.values = [{bucket:'A', count:100, status:'observed', ok:2 ** 53, total:2 ** 53}];
  const ref = parseReference('bucket,count,status,ok,total\nA,100,observed,9007199254740993,9007199254740993', '.csv');
  assert.ok(checkSpec(spec, ref, {csv:true}).errors.length);
});

test('field references distinguish literal column names from nested Vega paths', () => {
  const spec = chart(), key = 'm.n[0]';
  spec.usermeta.valueField = key;
  spec.encoding.x.field = key;
  for (const row of spec.data.values) {
    row[key] = row.count;
    row.m = {n:[1000]};
    delete row.count;
  }
  const ref = structuredClone(spec.data.values);
  assert.ok(codes(checkSpec(spec, ref)).includes('field'));
  spec.encoding.x.field = 'm\\.n\\[0\\]';
  assert.deepEqual(checkSpec(spec, ref).errors, []);
  assert.equal(spec.encoding.x.field, 'm\\.n\\[0\\]');
  ref[0][key] = 1000;
  assert.ok(codes(checkSpec(spec, ref)).includes('reference-total'));
});

test('format parsing and transforms cannot replace the checked source column', () => {
  const spec = chart();
  spec.data.format = {type:'json', parse:{count:'boolean'}};
  assert.ok(codes(checkSpec(spec)).includes('view'));
  spec.data.format = {type:'json'};
  assert.deepEqual(checkSpec(spec).errors, []);
  spec.layer = [{layer:[{mark:'bar', transform:[{calculate:'datum.bucket', as:'count'}]}]}];
  delete spec.mark;
  assert.ok(codes(checkSpec(spec)).includes('view'));
});

test('tooltip fields use the same static encoding checks in objects and arrays', () => {
  const spec = chart(), normal = {field:'bucket', type:'nominal'};
  for (const def of [{aggregate:'count', type:'quantitative'}, {field:'count', bin:true}]) {
    for (const tooltip of [def, [normal, def]]) {
      spec.encoding.tooltip = tooltip;
      assert.ok(checkSpec(spec).errors.some(e => e.field.includes('tooltip')));
    }
  }
  spec.encoding.tooltip = [normal, {field:'count', type:'quantitative'}];
  assert.deepEqual(checkSpec(spec).errors, []);
});

test('literal link columns are allowed and URL values still fail offline checks', () => {
  const spec = chart();
  spec.data.values[0].link = 'seedling';
  assert.deepEqual(checkSpec(spec).errors, []);
  spec.data.values[0].link = 'https://example.invalid/';
  assert.ok(codes(checkSpec(spec)).includes('offline'));
});

test('unsupported dynamic view properties identify their layer path', () => {
  const spec = chart();
  for (const [key, value] of [['signals', [{name:'cutoff', value:1}]], ['selection', {brush:{type:'interval'}}]]) {
    spec.layer = [{mark:'bar', [key]:value}];
    delete spec.mark;
    assert.ok(checkSpec(spec).errors.some(e => e.field === 'spec.layer[0].' + key));
  }
});

test('a measure on a channel the mark ignores does not reconcile the drawing', () => {
  const spec = chart();
  spec.mark = 'point';
  for (const row of spec.data.values) row.other = 100;
  spec.encoding.x.field = 'other';
  spec.encoding.text = {field:'count', type:'quantitative'};
  assert.ok(codes(checkSpec(spec)).includes('value-field'));
});

test('pixel endpoints, offsets and fixed lengths cannot stretch a zero bar', () => {
  for (const channel of ['x', 'y']) {
    const length = channel === 'x' ? 'width' : 'height';
    for (const prop of [channel + '2', channel + 'Offset', channel + '2Offset', length]) {
      for (const location of ['mark', 'bar', 'generic']) {
        const spec = chart();
        if (channel === 'y') [spec.encoding.x, spec.encoding.y] = [spec.encoding.y, spec.encoding.x];
        const mark = {type:'bar'};
        if (location === 'mark') mark[prop] = 60;
        else spec.config = {[location === 'bar' ? 'bar' : 'mark']:{[prop]:60}};
        spec.layer = [{layer:[{mark}]}];
        delete spec.mark;
        assert.ok(codes(checkSpec(spec)).includes('bar-zero'), [channel, prop, location].join(' '));
      }
    }
  }
  const spec = chart();
  spec.mark = {type:'bar', height:12};
  spec.encoding.x2 = {datum:0};
  assert.deepEqual(checkSpec(spec).errors, []);
});

test('only provable zero domains and shared position scales pass', () => {
  const spec = chart();
  spec.config = {scale:{zero:false}};
  assert.ok(codes(checkSpec(spec)).includes('bar-zero'));
  spec.encoding.x.scale = {zero:true};
  assert.deepEqual(checkSpec(spec).errors, []);
  spec.encoding.x.scale = {zero:false, domain:{unionWith:[0]}};
  assert.deepEqual(checkSpec(spec).errors, []);
  for (const scale of [{zero:false, domain:{unionWith:[2]}}, {domainMin:1, domain:{unionWith:[0]}}, {type:'threshold'}, {rangeMin:60}]) {
    spec.encoding.x.scale = scale;
    assert.ok(codes(checkSpec(spec)).includes('bar-zero'));
  }
  delete spec.config;
  delete spec.encoding.x.scale;
  spec.layer = [{mark:'bar'}, {mark:'point', encoding:{x:{...spec.encoding.x, scale:{domainMin:2}}}}];
  delete spec.mark;
  assert.ok(codes(checkSpec(spec)).includes('bar-zero'));
});

test('blend modes that depend on backdrop pixels cannot certify contrast', () => {
  for (const group of ['mark', 'bar']) {
    const spec = chart();
    spec.config = {[group]:{blend:'screen'}};
    assert.ok(codes(checkSpec(spec)).includes('contrast'));
  }
  const spec = chart();
  spec.mark = {type:'bar', blend:'multiply'};
  assert.ok(codes(checkSpec(spec)).includes('contrast'));
});

test('contrast follows the encoded color when it overrides a mark default', () => {
  const spec = chart();
  spec.config = {mark:{color:'#fff'}};
  spec.encoding.color = {value:'#0072b2'};
  assert.deepEqual(checkSpec(spec).errors, []);
  spec.encoding.color.value = '#fff';
  assert.ok(codes(checkSpec(spec)).includes('contrast'));
});

test('a chart-level view fill is the backdrop for mark contrast', () => {
  const spec = chart();
  spec.view = {fill:'#0072b2'};
  assert.ok(codes(checkSpec(spec)).includes('contrast'));
});

test('an explicit bar fill supplies the visible ink over the generic color', () => {
  const spec = chart();
  spec.encoding.color = {value:'#fff'};
  spec.encoding.fill = {value:'#0072b2'};
  assert.deepEqual(checkSpec(spec).errors, []);
});

test('a superseded color encoding cannot stand in for a measured field', () => {
  const spec = chart();
  spec.mark = 'point';
  spec.encoding.x = {field:'bucket', type:'nominal'};
  spec.encoding.color = {field:'count', type:'quantitative', scale:{range:['#0072b2']}};
  spec.encoding.fill = {value:'#0072b2'};
  assert.ok(codes(checkSpec(spec)).includes('value-field'));
});

test('omitting the length channel type cannot bypass a configured endpoint', () => {
  const spec = chart();
  delete spec.encoding.x.type;
  spec.config = {bar:{x2:60}};
  assert.ok(codes(checkSpec(spec)).includes('bar-zero'));
});

test('ambiguous length scale overrides cannot establish a zero baseline', () => {
  const spec = chart();
  for (const scale of [false, {zero:0}, {zero:false, domain:{unionWith:[0], param:'selection'}}]) {
    spec.encoding.x.scale = scale;
    assert.ok(codes(checkSpec(spec)).includes('bar-zero'));
  }
});
