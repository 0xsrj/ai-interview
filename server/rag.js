// Retrieval over the only material the interviewer may use:
// the product document, plus the job description of the current interview.
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { embed } from './gemini.js';
import { words } from './text.js';

const ROOT = new URL('../', import.meta.url);
const DOC = readFileSync(new URL('knowledge/product-document.md', ROOT), 'utf8');
const CACHE = new URL('data/embeddings.json', ROOT);

// Below this similarity a passage does not answer the question. Calibrated with test/live-checks.js.
export const MIN_SCORE = 0.63;
const MIN_LEXICAL = 0.5;

/** One chunk per heading, so every passage carries its own title. */
export function chunkMarkdown(md, source) {
  const chunks = [];
  const path = [];
  let body = [];
  const flush = () => {
    const text = body.join('\n').trim();
    if (text) chunks.push({ source, title: path.filter(Boolean).join(' > '), heading: path.filter(Boolean).at(-1) || source, text });
    body = [];
  };
  for (const line of md.split('\n')) {
    const h = /^(#{1,3})\s+(.+)/.exec(line);
    if (h) { flush(); path.length = h[1].length - 1; path[h[1].length - 1] = h[2].trim(); }
    else if (!/^\s*!\[/.test(line)) body.push(line);
  }
  flush();
  return chunks;
}

/** Job descriptions rarely have markdown headings, so group their lines instead. */
export function chunkPlain(text, source, size = 500) {
  const chunks = [];
  let cur = '';
  for (const line of text.split(/\n+/).map((l) => l.trim()).filter(Boolean)) {
    if (cur && cur.length + line.length > size) { chunks.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + line;
  }
  if (cur) chunks.push(cur);
  return chunks.map((t) => ({ source, title: source, heading: source, text: t }));
}

export const docChunks = chunkMarkdown(DOC, 'Product document');

export function section(heading) {
  const c = docChunks.find((x) => x.heading === heading);
  if (!c) throw new Error(`knowledge/product-document.md has no section "${heading}"`);
  return `## ${heading}\n${c.text}`;
}

/** Reads the "When to follow up" table so the document stays the source of the probes. */
export const followUps = section('When to follow up').split('\n')
  .filter((l) => l.startsWith('|')).slice(2)
  .map((l) => l.split('|').slice(1, 3).map((s) => s.trim()));

let cache = {};
try { if (existsSync(CACHE)) cache = JSON.parse(readFileSync(CACHE, 'utf8')); } catch { cache = {}; }
const key = (t) => createHash('sha256').update(t).digest('hex').slice(0, 24);

async function vectorise(chunks, persist) {
  await Promise.all(chunks.map(async (c) => {
    const text = `title: ${c.title} | text: ${c.text}`;
    const k = key(text);
    try {
      c.vector = cache[k] || await embed(text);
      if (persist) cache[k] = c.vector;
    } catch { c.vector = null; } // lexical search still covers this chunk
  }));
  if (persist) { mkdirSync(new URL('.', CACHE), { recursive: true }); writeFileSync(CACHE, JSON.stringify(cache)); }
  return chunks;
}

let docReady;
export const prepareDocument = () => (docReady ??= vectorise(docChunks, true));

const STOP = new Set('a an the is are was be to of in on for and or i my me you your it this that will do does did can could would what how when who why which with from at by if about have has there any we they'.split(' '));
const terms = (t) => new Set(words(t).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, '')));

function lexical(query, chunks) {
  const q = terms(query);
  if (!q.size) return [];
  return chunks.map((c) => {
    const t = terms(c.title + ' ' + c.text);
    let hit = 0;
    for (const w of q) if (t.has(w)) hit++;
    return { ...c, score: hit / q.size };
  });
}

export async function buildIndex(jd) {
  await prepareDocument();
  const jdChunks = await vectorise(chunkPlain(jd, 'Job description'), false);
  const all = [...jdChunks, ...docChunks];
  return {
    /** Returns the passages that answer the query, best first. Empty means "not in the document". */
    async search(query, k = 3) {
      let ranked, min = MIN_SCORE, method = 'embedding';
      try {
        if (all.some((c) => !c.vector)) throw new Error('missing vectors');
        const q = await embed(`task: search result | query: ${query}`, 4_000);
        ranked = all.map((c) => ({ ...c, score: c.vector.reduce((s, x, i) => s + x * q[i], 0) }));
      } catch {
        method = 'lexical'; min = MIN_LEXICAL; ranked = lexical(query, all);
      }
      ranked.sort((a, b) => b.score - a.score);
      return { method, best: ranked[0]?.score ?? 0, passages: ranked.filter((c) => c.score >= min).slice(0, k).map(({ source, title, text, score }) => ({ source, title, text, score })) };
    },
  };
}
