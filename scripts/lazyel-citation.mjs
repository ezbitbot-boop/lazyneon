// Minimal port of Lazyel 0.3.3 referenceFaults (MIT, Copyright (c) 2026 ezbitbot-boop).
// https://github.com/ezbitbot-boop/lazyel/blob/38cb09a19feadc1143951e503cec7cee9095f7fe/lib/run.mjs#L1880-L1940
// See LICENSES/lazyel-MIT.txt. One required quote per entry, extended to workflow file types.
// The parent supplies only the files it read, rechecked for changes since this round started.
export function citationLocation(line, documents) {
 if (typeof line !== 'string' || /[\r\n]/.test(line)) return null;
 const match = /\[(?:source|출처):\s*([^\]:]+):(\d+)\]$/i.exec(line);
 if (!match) return null;
 // JSON keys and quoted commands contain straight quotes; curly delimiters may enclose them verbatim.
 const quoted = /^(?:“([^“”]+)”|["“]([^"“”]+)["”])\s*$/.exec(line.slice(0, match.index));
 const quote = quoted?.[1] ?? quoted?.[2];
 const file = match[1].replace(/^\.\//, '');
 const number = Number(match[2]);
 const source = documents.get(file)?.split(/\r?\n/)[number - 1];
 if (!quote?.trim() || !source?.trim() || !source.includes(quote)) return null;
 return { file, number };
}
