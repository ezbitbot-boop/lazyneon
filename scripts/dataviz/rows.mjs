const present = value => typeof value === 'string' && value.trim() !== '';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function close(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (Number.isInteger(a) && Number.isInteger(b)) return a === b;
  return Math.abs(a - b) <= 8 * Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
}

function numeric(value, csv) {
  if (csv && present(value) && /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(value)) return Number(value);
  return typeof value === 'number' ? value : NaN;
}

// CSV retains the original count. An unsafe JSON number may already have rounded.
function quantity(value, csv) {
  if (csv && typeof value === 'string' && /^[-+]?\d+$/.test(value)) return BigInt(value);
  const number = numeric(value, csv);
  if (Number.isSafeInteger(number)) return BigInt(number);
  return Number.isInteger(number) ? NaN : number;
}

function addTotal(a, b) {
  if (typeof a === 'bigint' && typeof b === 'bigint') return a + b;
  const sum = Number(a) + Number(b);
  return [a, b, sum].some(v => Math.abs(Number(v)) > Number.MAX_SAFE_INTEGER) ? NaN : sum;
}

function sameTotal(a, b) {
  if (typeof a === 'bigint' && typeof b === 'bigint') return a === b;
  return close(Number(a), Number(b));
}

function boundary(value, csv) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) return Date.parse(value);
  return numeric(value, csv);
}

export function checkRows(spec, reference, csv, error, human) {
  const meta = spec.usermeta ?? {};
  for (const name of ['source', 'unit', 'aggregation', 'period', 'timezone', 'valueField', 'statusField']) {
    if (!present(meta[name])) error('metadata', 'usermeta.' + name, 'Missing ' + name + '.', 'Name the source, units and aggregation contract.');
  }
  const {bucketFields, valueField, statusField, ratio, bin} = meta;
  if (!Array.isArray(bucketFields) || !bucketFields.length || !bucketFields.every(present) ||
      new Set(bucketFields).size !== bucketFields.length) {
    error('bucket', 'usermeta.bucketFields', 'Bucket keys are missing or ambiguous.', 'List the distinct columns identifying one displayed row.');
    return;
  }
  if (ratio !== undefined && (!object(ratio) || !present(ratio.numerator) || !present(ratio.denominator) ||
      ratio.numerator === ratio.denominator || ![1, 100].includes(ratio.factor))) {
    error('denominator', 'usermeta.ratio', 'Invalid ratio definition.', 'Specify numerator, denominator and factor (1 or 100).');
    return;
  }
  if (!ratio && /%|percent|백분율|퍼센트|비율|^ratio$/i.test(meta.unit)) {
    error('denominator', 'usermeta.ratio', 'The unit describes a ratio without its denominator.', 'Declare the two source columns and factor.');
  }
  if (bin !== undefined && (!object(bin) || bin.closure !== '[)' || !present(bin.start) || !present(bin.end) ||
      bin.start === bin.end || !bucketFields.includes(bin.start))) {
    error('bin', 'usermeta.bin', 'Invalid interval contract.', 'Name the start and end columns, key by start and set closure to [).');
    return;
  }

  function collect(rows, name, isReference) {
    const groups = new Map(), intervals = new Map();
    if (!Array.isArray(rows) || !rows.length) {
      error('rows', name, 'Expected a nonempty inline table.', 'Provide an array of row objects.');
      return groups;
    }
    const fromCSV = isReference && csv;
    for (const [index, row] of rows.entries()) {
      const path = `${name}[${index}]`;
      if (!object(row) || !bucketFields.every(k => Object.hasOwn(row, k) && (present(row[k]) || Number.isFinite(row[k])))) {
        error('bucket', path, 'A row lacks a bucket key.', 'Supply each declared bucket column.');
        continue;
      }
      // CSV keys are text. Keep leading zeros and composite key boundaries intact.
      const key = JSON.stringify(bucketFields.map(k => String(row[k])));
      const status = row[statusField];
      const unavailable = status === 'missing' || status === 'parse-error';
      const val = quantity(row[valueField], fromCSV);
      if (!['observed', 'partial', 'missing', 'parse-error'].includes(status) ||
          (unavailable ? row[valueField] !== null : !Number.isFinite(Number(val)))) {
        error('status', path, 'Status or numeric value is invalid.', 'Use finite values, safe JSON integers, plain digits for large CSV counts and explicit null for missing/parse-error.');
        continue;
      }
      let numerator = 0n, denominator = 0n;
      if (ratio && !unavailable) {
        numerator = quantity(row[ratio.numerator], fromCSV);
        denominator = quantity(row[ratio.denominator], fromCSV);
        if (!Number.isFinite(Number(denominator)) || denominator <= 0 ||
            !close(Number(val), Number(numerator) / Number(denominator) * ratio.factor)) {
          error('denominator', path, 'Value differs from the ratio or its denominator is invalid.', 'Use a positive finite denominator and the unrounded quotient.');
        }
      }
      let bounds;
      if (bin) {
        const low = boundary(row[bin.start], fromCSV), high = boundary(row[bin.end], fromCSV);
        bounds = JSON.stringify([low, high]);
        if (!Number.isFinite(low) || !Number.isFinite(high) || low >= high) {
          error('bin', path, 'Invalid bin limits.', 'Supply finite increasing limits.');
        }
        if (isReference && bin.sampleField) {
          const sample = boundary(row[bin.sampleField], fromCSV);
          if (!(sample >= low && sample < high)) error('bin', path, 'Sample is outside its bin.', 'Assign boundary values to the bin starting there.');
        }
        if (!isReference) {
          const series = JSON.stringify(bucketFields.filter(k => k !== bin.start && k !== bin.end).map(k => row[k]));
          if (!intervals.has(series)) intervals.set(series, []);
          intervals.get(series).push([low, high, path]);
        }
      }
      const prior = groups.get(key);
      if (prior && (!isReference || prior.status !== status || prior.bounds !== bounds)) {
        error('bucket', path, 'Duplicate display bucket or incompatible reference rows.', 'Use one display row per bucket and consistent reference status and limits.');
      }
      groups.set(key, {status, bounds, sum: addTotal(prior?.sum ?? 0n, unavailable ? 0n : val),
        numerator: addTotal(prior?.numerator ?? 0n, numerator), denominator: addTotal(prior?.denominator ?? 0n, denominator)});
    }
    for (const series of intervals.values()) {
      series.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < series.length; i++) {
        if (series[i][0] < series[i - 1][1]) error('bin', series[i][2], 'Bins overlap.', 'Use disjoint half-open intervals.');
      }
    }
    return groups;
  }
  const actual = collect(spec.data?.values, 'data.values', false);
  if (reference === undefined) {
    human('reference', 'reference', 'No independent totals supplied.', 'Compare with a CSV or JSON table from the same period.');
    return;
  }
  const expected = collect(reference, 'reference', true);
  for (const key of new Set([...actual.keys(), ...expected.keys()])) {
    const a = actual.get(key), b = expected.get(key);
    if (!a || !b || a.status !== b.status || a.bounds !== b.bounds ||
        !(ratio ? sameTotal(a.numerator, b.numerator) && sameTotal(a.denominator, b.denominator) : sameTotal(a.sum, b.sum))) {
      error('reference-total', 'reference ' + key, 'Bucket membership, status, bounds or totals differ.', 'Recompute this bucket with the same units, denominator and coverage.');
    }
  }
}
