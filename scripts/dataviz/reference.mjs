// A quoted CSV field may contain commas, doubled quotes and physical newlines.
export function parseReference(text, extension) {
  text = text.replace(/^\uFEFF/, '');
  if (extension === '.json') return JSON.parse(text);
  if (extension !== '.csv') throw new Error('Reference must be a .csv or .json table.');

  const records = [];
  let fields = [], value = '', quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === ',' || char === '\r' || char === '\n') {
      fields.push(value);
      value = '';
      closed = false;
      if (char !== ',') {
        if (char === '\r' && text[i + 1] === '\n') i++;
        records.push(fields);
        fields = [];
      }
    } else if (char === '"' && !value && !closed) {
      quoted = true;
    } else {
      if (closed || char === '"') throw new Error('Invalid quoting in reference CSV.');
      value += char;
    }
  }
  if (quoted) throw new Error('Unclosed quoted CSV field.');
  if (fields.length || value || closed) records.push([...fields, value]);
  const header = records.shift();
  if (!header?.length || header.includes('') || new Set(header).size !== header.length) {
    throw new Error('CSV columns must have distinct, nonempty names.');
  }
  return records.map((row, i) => {
    if (row.length !== header.length) throw new Error(`CSV row ${i + 2} has the wrong number of fields.`);
    return Object.fromEntries(header.map((key, j) => [key, row[j] === '' ? null : row[j]]));
  });
}
