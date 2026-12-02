import {primaryPaint} from './colors.mjs';

const record = value => value && typeof value === 'object' && !Array.isArray(value);
const marks = new Set(['bar', 'line', 'point', 'circle', 'square', 'rect', 'text', 'tick']);
const colorChannels = ['color', 'fill', 'stroke'];

// Metadata and reference headers name literal columns. Vega field definitions use
// path syntax. Only an escaped single-column path can be reconciled with that table.
function checkedDefinition(def, channel, path, rows, error) {
  if (channel === 'tooltip' && def === null) return null;
  if (!record(def) || ['condition', 'aggregate', 'timeUnit', 'stack'].some(k => def[k] != null) ||
      ['field', 'datum', 'value'].filter(k => Object.hasOwn(def, k)).length !== 1 ||
      (channel === 'tooltip' && def.bin)) {
    error('encoding', path, 'Unsupported computed or ambiguous channel.', 'Encode a materialized field or a constant.');
    return {};
  }
  if (!Object.hasOwn(def, 'field')) return def;
  if (typeof def.field !== 'string' || !/^(?:[^.[\]\\]|\\[.[\]])+$/u.test(def.field)) {
    error('field', path, 'Expected a flat column reference.', 'Materialize nested paths or escape literal dots and brackets in the encoding.');
    return {};
  }
  const field = def.field.replace(/\\([.[\]])/gu, '$1');
  if (!rows.length || rows.some(row => !Object.hasOwn(row, field))) {
    error('field', path, 'Encoded column is absent.', 'Use a field present on every row.');
  } else if (def.type === 'quantitative' && rows.some(row => row[field] !== null && !Number.isFinite(row[field]))) {
    error('field', path, 'Quantitative field contains a nonnumeric value.', 'Use numbers or explicit null with collection status.');
  }
  return {...def, field};
}

function checkBarScale(def, defaults, rows, measure, field, error) {
  const scale = {...defaults, ...def.scale};
  const {domain, domainMin, domainMax} = scale;
  const fixed = Array.isArray(domain) && domain.length >= 2 && domain.every(Number.isFinite);
  const union = domain?.unionWith;
  const extended = Array.isArray(union) && union.length > 0 && union.every(Number.isFinite) && Object.keys(domain).length === 1;
  const min = domainMin ?? (fixed ? domain.reduce((a, b) => Math.min(a, b)) : undefined);
  const max = domainMax ?? (fixed ? domain.reduce((a, b) => Math.max(a, b)) : undefined);
  const explicitZero = min === 0 || max === 0 || (min < 0 && max > 0) ||
    (extended && union.some(v => v <= 0) && union.some(v => v >= 0));
  const customRange = ['range', 'rangeMin', 'rangeMax'].some(k => k in scale);
  if ((def.scale !== undefined && !record(def.scale)) || customRange ||
      (scale.type !== undefined && !['linear', 'sqrt', 'pow', 'symlog'].includes(scale.type)) ||
      (scale.zero !== undefined && typeof scale.zero !== 'boolean') ||
      (scale.zero === false && !explicitZero) || (domain !== undefined && !fixed && !extended) ||
      [domainMin, domainMax].some(v => v !== undefined && !Number.isFinite(v)) || min > 0 || max < 0) {
    error('bar-zero', field, 'Length scale does not guarantee a zero baseline.', 'Use a continuous scale with a domain including zero and its default position range.');
  }
  if (rows.some(row => Number.isFinite(row[measure]) && (row[measure] < min || row[measure] > max))) {
    error('bar-domain', field, 'The fixed axis cuts off a bar.', 'Extend the domain to the full measured range.');
  }
}

function axisChecks(view, channel, def, rows, meta, bar, barAxes, error, warn) {
  const {type, path, encoding} = view;
  const field = path + '.encoding.' + channel;
  const scale = def.scale ?? {};
  if (def.axis?.tickCount > 12 || def.axis?.values?.length > 12) warn('ticks', field, 'More than 12 ticks requested.', 'Reduce tick density at the intended width.');
  if (['nominal', 'ordinal'].includes(def.type) && new Set(rows.map(r => r[def.field])).size > 12) {
    warn('categories', field, 'More than 12 categories.', 'Sort, split into panels or use the table.');
  }
  if (scale.type === 'log') {
    const values = rows.map(r => r[def.field]).filter(v => v != null);
    const limits = [scale.domainMin, scale.domainMax, ...(Array.isArray(scale.domain) ? scale.domain : [])].filter(v => v !== undefined);
    if ([...values, ...limits].some(v => !Number.isFinite(v) || v <= 0)) error('log', field, 'Log scale includes a nonpositive or nonnumeric value.', 'Use a linear scale or supply positive measurements.');
  }
  if (type !== 'bar' || !['x', 'y'].includes(channel)) return;
  const end = encoding[channel + '2'];
  if (meta.bin && meta.bin.start === def.field) {
    if (end?.field !== meta.bin.end) error('bin', field, 'Drawn interval differs from the checked interval.', 'Map the secondary position to the declared end column.');
    return;
  }
  if (def.type !== 'quantitative') return;
  const other = encoding[channel === 'x' ? 'y' : 'x'];
  if (other?.type === 'quantitative' && other.field !== meta.bin?.start) {
    const lengthChannel = bar.orient === 'horizontal' ? 'x' : 'y';
    if (channel !== lengthChannel) return;
  }
  if (def.field !== meta.valueField) {
    error('value-field', field, 'Bar length differs from the checked measure.', 'Map the length channel to usermeta.valueField.');
  }
  barAxes.get(channel).add(view);
  const length = channel === 'x' ? 'width' : 'height';
  const geometry = [channel, channel + '2', channel + 'c', channel + 'Offset', channel + '2Offset', length];
  if (geometry.some(k => k in bar) || (end && end.datum !== 0) ||
      (bar.orient && bar.orient !== (channel === 'x' ? 'horizontal' : 'vertical'))) {
    error('bar-zero', field, 'A bar endpoint or length can override the measured value.', 'Use the measured position and its zero baseline without pixel overrides.');
  }
}

export function checkViews(spec, error, warn) {
  const views = [];
  const barAxes = new Map([['x', new Set()], ['y', new Set()]]);
  const rows = (Array.isArray(spec.data?.values) ? spec.data.values : []).filter(record);
  const meta = spec.usermeta ?? {};
  const format = spec.data?.format;
  if (format !== undefined && (!record(format) || (format.type !== undefined && format.type !== 'json') ||
      Object.keys(format).some(k => k !== 'type'))) {
    error('view', 'spec.data.format', 'Input formatting can change the displayed table.', 'Materialize parsed values in the inline JSON rows.');
  }
  function visit(node, path, inherited) {
    if (!record(node)) {
      error('view', path, 'Expected a chart object.', 'Use a unit chart or layers sharing one table.');
      return;
    }
    const encoding = {...inherited, ...node.encoding};
    const unsupported = ['transform', 'facet', 'repeat', 'concat', 'vconcat', 'hconcat', 'params', 'datasets', 'signals', 'selection'];
    if (node !== spec) unsupported.push('data', 'config');
    for (const key of unsupported.filter(k => k in node)) {
      error('view', path + '.' + key, 'The displayed rows cannot be reconciled with the inline table.', 'Materialize the displayed rows and use a unit or shared-data layer spec.');
    }
    for (const guide of ['axis', 'scale']) {
      if (['x', 'y'].some(k => node.resolve?.[guide]?.[k] === 'independent')) error('dual-axis', path + '.resolve.' + guide, 'Independent position axes.', 'Split different scales into separate charts.');
    }
    if (Array.isArray(node.layer) && node.layer.length) {
      node.layer.forEach((child, i) => visit(child, path + '.layer[' + i + ']', encoding));
      return;
    }
    const mark = typeof node.mark === 'string' ? {type: node.mark} : node.mark ?? {};
    for (const [channel, def] of Object.entries(encoding)) {
      const field = path + '.encoding.' + channel;
      encoding[channel] = channel === 'tooltip' && Array.isArray(def)
        ? def.map((item, i) => checkedDefinition(item, channel, field + '[' + i + ']', rows, error))
        : checkedDefinition(def, channel, field, rows, error);
    }
    const view = {type: mark.type, mark, encoding, path};
    const bar = {...spec.config?.mark, ...spec.config?.bar, ...mark};
    views.push(view);
    if (!marks.has(mark.type) || ['z', 'z2', 'depth'].some(key => key in encoding || key in Object(mark))) {
      error('mark', path + '.mark', 'Unsupported or three-dimensional mark.', 'Use a flat bar, line, point, circle, square, tick, rect or text mark.');
    }
    if (!encoding.x || !encoding.y) error('view', path + '.encoding', 'Missing position channels.', 'Declare both x and y.');
    for (const [channel, def] of Object.entries(encoding)) {
      if (channel === 'tooltip') continue;
      const field = path + '.encoding.' + channel;
      if (!['x', 'x2', 'y', 'y2', 'size', 'shape', 'text', ...colorChannels].includes(channel)) {
        error('encoding', field, 'Unsupported computed channel.', 'Encode a materialized field or a constant.');
        continue;
      }
      if (def.bin && !(def.bin === 'binned' && meta.bin?.start === def.field && encoding[channel + '2']?.field === meta.bin?.end)) {
        error('bin', field, 'Encoding does not use the declared bin limits.', 'Use pre-binned start and end columns with the [) contract.');
      }
      axisChecks(view, channel, def, rows, meta, bar, barAxes, error, warn);
    }
    if (view.type === 'bar' && !barAxes.get('x').has(view) && !barAxes.get('y').has(view)) {
      error('bar-zero', path + '.encoding', 'Cannot identify the bar length scale.', 'Declare a quantitative x or y length channel for the checked measure.');
    }
  }
  visit(spec, 'spec', {});
  for (const channel of ['x', 'y']) {
    // Layers share position scales. A sibling can supply the domain or range.
    const bars = barAxes.get(channel);
    if (bars.size) {
      for (const view of views) {
        const def = view.encoding[channel];
        if (def && (bars.has(view) || def.scale !== undefined)) {
          checkBarScale(def, spec.config?.scale, rows, meta.valueField, view.path + '.encoding.' + channel, error);
        }
      }
    }
    const sides = new Set(views.filter(v => v.encoding[channel]?.axis !== null)
      .map(v => v.encoding[channel]?.axis?.orient ?? (channel === 'x' ? 'bottom' : 'left')));
    if (sides.size > 1) error('dual-axis', 'encoding.' + channel + '.axis.orient', 'Layers place axes on opposing sides.', 'Use one shared axis or separate charts.');
  }
  if (!views.some(view => {
    const {type, encoding, mark} = view;
    const config = spec.config ?? {};
    const paint = primaryPaint(view, config);
    const drawn = ['x', 'y', 'fill', 'stroke'];
    if (!(encoding[paint] || mark[paint] || config[type]?.[paint] || config.mark?.[paint])) drawn.push('color');
    if (type === 'text') drawn.push('text');
    if (type === 'point') drawn.push('shape');
    if (type !== 'rect') drawn.push('size');
    if (type === 'bar' || type === 'rect') drawn.push('x2', 'y2');
    return drawn.some(channel => encoding[channel]?.field === meta.valueField);
  })) {
    error('value-field', 'usermeta.valueField', 'The checked measure is not drawn.', 'Map the displayed measure to its actual column.');
  }
  for (const view of views) {
    for (const ch of colorChannels) {
      const field = view.encoding[ch]?.field;
      if (!field) continue;
      const redundant = ['x', 'y'].some(k => view.encoding[k]?.field === field) ||
        (view.type === 'point' && view.encoding.shape?.field === field) ||
        (view.type !== 'rect' && view.encoding.size?.field === field) ||
        views.some(v => v.type === 'text' && v.encoding.text?.field === field &&
          ['x', 'y'].every(k => v.encoding[k]?.field === view.encoding[k]?.field));
      if (!redundant) error('color-only', view.path + '.encoding.' + ch, 'Only color identifies ' + field + '.', 'Also encode the same field by position, shape, size or a direct text label.');
    }
  }
  return views;
}
