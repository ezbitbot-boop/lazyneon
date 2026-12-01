const record = value => value && typeof value === 'object' && !Array.isArray(value);
const marks = new Set(['bar', 'line', 'point', 'circle', 'square', 'rect', 'text', 'tick']);
const colorChannels = ['color', 'fill', 'stroke'];

function axisChecks(view, channel, def, rows, meta, error, warn) {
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
    const lengthChannel = view.mark.orient === 'horizontal' ? 'x' : 'y';
    if (channel !== lengthChannel) return;
  }
  if (def.field !== meta.valueField) {
    error('value-field', field, 'Bar length differs from the checked measure.', 'Map the length channel to usermeta.valueField.');
  }
  const domain = scale.domain;
  const fixed = Array.isArray(domain) && domain.length >= 2 && domain.every(Number.isFinite);
  const min = scale.domainMin ?? (fixed ? Math.min(...domain) : undefined);
  const max = scale.domainMax ?? (fixed ? Math.max(...domain) : undefined);
  const explicitZero = min === 0 || max === 0 || (min < 0 && max > 0);
  if (scale.type === 'log' || def.scale === null || (scale.zero === false && !explicitZero) ||
      (domain !== undefined && !fixed) || min > 0 || max < 0 || (end && end.datum !== 0)) {
    error('bar-zero', field, 'Length-encoded bar lacks a zero baseline.', 'Use a linear domain including zero and draw each bar from zero.');
  }
  if (rows.some(row => Number.isFinite(row[def.field]) && (row[def.field] < min || row[def.field] > max))) {
    error('bar-domain', field, 'The fixed axis cuts off a bar.', 'Extend the domain to the full measured range.');
  }
}

export function checkViews(spec, error, warn) {
  const views = [];
  const rows = (Array.isArray(spec.data?.values) ? spec.data.values : []).filter(record);
  const meta = spec.usermeta ?? {};
  function visit(node, path, inherited) {
    if (!record(node)) {
      error('view', path, 'Expected a chart object.', 'Use a unit chart or layers sharing one table.');
      return;
    }
    const encoding = {...inherited, ...node.encoding};
    if ((node !== spec && node.data !== undefined) || ['transform', 'facet', 'repeat', 'concat', 'vconcat', 'hconcat', 'params', 'datasets'].some(k => k in node)) {
      error('view', path, 'The displayed rows cannot be reconciled with the inline table.', 'Materialize the displayed rows and use a unit or shared-data layer spec.');
    }
    for (const guide of ['axis', 'scale']) {
      if (['x', 'y'].some(k => node.resolve?.[guide]?.[k] === 'independent')) error('dual-axis', path + '.resolve.' + guide, 'Independent position axes.', 'Split different scales into separate charts.');
    }
    if (Array.isArray(node.layer) && node.layer.length) {
      node.layer.forEach((child, i) => visit(child, path + '.layer[' + i + ']', encoding));
      return;
    }
    const mark = typeof node.mark === 'string' ? {type: node.mark} : node.mark ?? {};
    const view = {type: mark.type, mark, encoding, path};
    views.push(view);
    if (!marks.has(mark.type) || ['z', 'z2', 'depth'].some(key => key in encoding || key in Object(mark))) {
      error('mark', path + '.mark', 'Unsupported or three-dimensional mark.', 'Use a flat bar, line, point, circle, square, tick, rect or text mark.');
    }
    if (!encoding.x || !encoding.y) error('view', path + '.encoding', 'Missing position channels.', 'Declare both x and y.');
    for (const [channel, def] of Object.entries(encoding)) {
      if (channel === 'tooltip') continue;
      const field = path + '.encoding.' + channel;
      if (!record(def) || !['x', 'x2', 'y', 'y2', 'size', 'shape', 'text', ...colorChannels].includes(channel) ||
          ['condition', 'aggregate', 'timeUnit', 'stack'].some(k => def[k] != null)) {
        error('encoding', field, 'Unsupported computed channel.', 'Encode a materialized field or a constant.');
        continue;
      }
      if (def.field !== undefined && (!rows.length || rows.some(row => !Object.hasOwn(row, def.field)))) error('field', field, 'Encoded column is absent.', 'Use a field present on every row.');
      if (def.type === 'quantitative' && def.field && rows.some(row => row[def.field] !== null && !Number.isFinite(row[def.field]))) {
        error('field', field, 'Quantitative field contains a nonnumeric value.', 'Use numbers or explicit null with collection status.');
      }
      if (def.bin && !(def.bin === 'binned' && meta.bin?.start === def.field && encoding[channel + '2']?.field === meta.bin?.end)) {
        error('bin', field, 'Encoding does not use the declared bin limits.', 'Use pre-binned start and end columns with the [) contract.');
      }
      axisChecks(view, channel, def, rows, meta, error, warn);
    }
  }
  visit(spec, 'spec', {});
  for (const channel of ['x', 'y']) {
    const sides = new Set(views.filter(v => v.encoding[channel]?.axis !== null)
      .map(v => v.encoding[channel]?.axis?.orient ?? (channel === 'x' ? 'bottom' : 'left')));
    if (sides.size > 1) error('dual-axis', 'encoding.' + channel + '.axis.orient', 'Layers place axes on opposing sides.', 'Use one shared axis or separate charts.');
  }
  if (!views.some(v => Object.entries(v.encoding).some(([k, d]) => k !== 'tooltip' && d?.field === meta.valueField))) {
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
