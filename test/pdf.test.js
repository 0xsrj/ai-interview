import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdfBytes, readable, readJobPdf, analyseOnce, JD_CHARS } from '../server/jd.js';

const file = (name) => readFileSync(new URL(`fixtures/${name}`, import.meta.url)).toString('base64');
const b64 = (s) => Buffer.from(s).toString('base64');
const noOcr = () => { throw new Error('Gemini must not be called'); };

test('a PDF with text is read here, without Gemini', async () => {
  const r = await readJobPdf(file('text.pdf'), noOcr);
  assert.match(r.text, /Branch Manager, retail bank/);
  assert.match(r.text, /deposit target of ₹5 crore\./);
  assert.equal(r.scanned, false);
  assert.equal(r.shortened, false);
});
test('a scan goes to Gemini, and its text is limited', async () => {
  const r = await readJobPdf(file('no-text.pdf'), async () => 'word '.repeat(5000));
  assert.equal(r.scanned, true);
  assert.equal(r.shortened, true);
  assert.equal(r.text.length, JD_CHARS);
});
test('unusable files get a specific reason', async () => {
  const says = (data, pattern, ocr = noOcr) => assert.rejects(readJobPdf(data, ocr), (e) => pattern.test(e.message) && e.status >= 400 && e.status < 500);
  await says('', /empty/);
  await says(undefined, /empty/);
  await says(b64('just some text'), /not a PDF/);
  await says(b64('PK\u0003\u0004 word'), /Word document/);
  await says(b64('%PDF-1.7\ngarbage'), /damaged/);
  await says(file('locked.pdf'), /password/);
  await says(file('no-text.pdf'), /could not find any text/, async () => '');
});
test('the size limit is 10 MB of file, not of base64', () => {
  const big = Buffer.alloc(10_000_000); big.write('%PDF-1.7');
  assert.equal(pdfBytes(big.toString('base64')).length, 10_000_000);
  assert.throws(() => pdfBytes(Buffer.concat([big, Buffer.from('x')]).toString('base64')), /over 10 MB/);
});
test('text hidden by its fonts counts as unreadable', () => {
  assert.equal(readable(['\uE001\uE002\uE003 '.repeat(100)]), false);
  assert.equal(readable(['क्षेत्रीय बिक्री प्रबंधक, लखनऊ। '.repeat(10)]), true);
  assert.equal(readable(['Lead a team of twelve sales officers across the region. '.repeat(3), '', '']), false);
});
test('the same job description is analysed once, but a failure can be retried', async () => {
  let calls = 0;
  const ok = async () => ({ status: 'ok', n: ++calls });
  await Promise.all([analyseOnce('one', {}, ok), analyseOnce('one', {}, ok)]);
  await analyseOnce('one', { chosenRole: 'HR' }, ok);
  assert.equal(calls, 2);
  await assert.rejects(analyseOnce('two', {}, async () => { throw new Error('busy'); }));
  assert.equal((await analyseOnce('two', {}, ok)).status, 'ok');
});
