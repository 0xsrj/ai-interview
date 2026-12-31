// Shared text matching. Used to check that quotes really occur in a source.
const FOLD = { '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-' };

/** Lower-cases and strips punctuation, keeping a map back to original positions. */
function fold(source) {
  let out = '';
  const map = [];
  for (let i = 0; i < source.length; i++) {
    const c = (FOLD[source[i]] || source[i]).toLowerCase();
    if (/[\p{L}\p{M}\p{N}%₹]/u.test(c)) {
      for (const ch of c) { out += ch; map.push(i); }
    } else if (c !== "'" && out && !out.endsWith(' ')) { out += ' '; map.push(i); }
  }
  return { out, map };
}

/** Finds a quote in a source. Returns the exact source text and its position, or null. */
export function findQuote(source, quote) {
  const s = fold(source);
  const q = fold(quote).out.trim();
  if (!q) return null;
  const at = (' ' + s.out + ' ').indexOf(' ' + q + ' ');
  if (at < 0) return null;
  const start = s.map[at];
  const end = s.map[at + q.length - 1] + 1;
  return { text: source.slice(start, end), start, end };
}

export const words = (t) => fold(t).out.trim().split(' ').filter(Boolean);
export const oneLine = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
