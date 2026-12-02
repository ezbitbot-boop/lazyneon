// The renderer applies the same defaults that the checker measures.
export function themeConfig(dark) {
  const ink = dark ? '#ffffff' : '#111111';
  return {
    background: dark ? '#101010' : '#ffffff',
    axis: {labelColor: ink, titleColor: ink},
    legend: {labelColor: ink, titleColor: ink},
    title: {color: ink, subtitleColor: ink},
    mark: {color: '#0072b2', opacity: 1},
    point: {filled: true, opacity: 1},
    text: {color: ink}
  };
}

function luminance(css) {
  const names = {white: '#ffffff', black: '#000000'};
  let hex = typeof css === 'string' && (Object.hasOwn(names, css) ? names[css] : css);
  if (!hex || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(hex)) return NaN;
  hex = hex.slice(1);
  if (hex.length === 3) hex = [...hex].map(c => c + c).join('');
  return hex.match(/../g).reduce((sum, c, i) => {
    const s = parseInt(c, 16) / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  }, 0);
}

function markColors(view, config, defaults) {
  const {mark, type, encoding} = view;
  const colors = [];
  for (const channel of ['fill', 'stroke', 'color']) {
    const def = encoding[channel];
    if (def?.field) {
      const range = def.scale?.range;
      colors.push(...(Array.isArray(range) && range.length ? range : [undefined]));
    } else if (def) colors.push(def.value);
    const literal = mark[channel] ?? config[type]?.[channel] ?? config.mark?.[channel];
    if (literal !== undefined) colors.push(literal);
  }
  return colors.length ? colors : [defaults[type]?.color ?? defaults.mark.color];
}

export function checkColors(spec, views, error) {
  const config = spec.config ?? {};
  for (const dark of [false, true]) {
    const defaults = themeConfig(dark);
    const background = spec.background ?? config.background ?? defaults.background;
    const theme = dark ? 'dark' : 'light';
    function measure(field, color, surface, limit) {
      const a = luminance(color), b = luminance(surface);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (!(ratio >= limit)) {
        const value = Number.isFinite(ratio) ? ratio.toFixed(2) + ':1' : 'unknown';
        error('contrast', field, `${theme} contrast is ${value} (minimum ${limit}:1).`,
          'Use opaque #RGB or #RRGGBB foreground and background colors that meet the threshold.');
      }
    }
    const plot = config.view?.fill ?? background;
    for (const [key, group] of Object.entries(config)) {
      if (/^(axis|legend|title|style)/.test(key) && group && typeof group === 'object') {
        for (const [prop, value] of Object.entries(group)) {
          if (['labelColor', 'titleColor', 'subtitleColor', 'color'].includes(prop)) measure('config.' + key + '.' + prop, value, background, 4.5);
        }
      }
    }
    for (const group of ['axis', 'legend', 'title']) {
      for (const [prop, value] of Object.entries(defaults[group])) measure('config.' + group + '.' + prop, config[group]?.[prop] ?? value, background, 4.5);
    }
    const rects = [];
    for (const view of views) {
      const {encoding, path, type} = view;
      const colors = markColors(view, config, defaults);
      const behind = rects.filter(r => r.x === encoding.x?.field && r.y === encoding.y?.field);
      const surfaces = type === 'text' && behind.length ? behind.flatMap(r => r.colors) : [plot];
      for (const color of colors) {
        for (const surface of surfaces) measure(path + '.mark', color, surface, type === 'text' ? 4.5 : 3);
      }
      if (type === 'rect') rects.push({x: encoding.x?.field, y: encoding.y?.field, colors});
      for (const [channel, def] of Object.entries(encoding)) {
        for (const guide of ['axis', 'legend']) {
          for (const prop of ['labelColor', 'titleColor']) {
            const value = def?.[guide]?.[prop];
            if (value !== undefined) measure(path + '.encoding.' + channel + '.' + guide + '.' + prop, value, background, 4.5);
          }
        }
      }
    }
    for (const prop of ['color', 'subtitleColor']) {
      if (spec.title?.[prop]) measure('title.' + prop, spec.title[prop], background, 4.5);
    }
  }
}
