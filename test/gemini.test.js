import test from 'node:test';
import assert from 'node:assert/strict';
import { generateJSON } from '../server/gemini.js';

test('after the first model fails, a slow second model is overtaken after 6 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'warn', () => {}); t.mock.method(console, 'log', () => {});
  const asked = [];
  t.mock.method(globalThis, 'fetch', (url) => {
    const model = /models\/([^:]+):/.exec(url)[1]; asked.push(model);
    if (model === 'a') return Promise.resolve(new Response('{"error":{"message":"quota"}}', { status: 429 }));
    if (model === 'b') return new Promise(() => {});
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] })));
  });
  const settle = () => new Promise((r) => setImmediate(r));
  const result = generateJSON({ models: ['a', 'b', 'c'], system: '', prompt: '', schema: {}, hedge: 20_000 });
  for (let i = 0; i < 5; i++) await settle();
  assert.deepEqual(asked, ['a', 'b']);
  t.mock.timers.tick(5_999); await settle(); assert.deepEqual(asked, ['a', 'b']);
  t.mock.timers.tick(1);
  assert.deepEqual(await result, { ok: true });
  assert.deepEqual(asked, ['a', 'b', 'c']);
});
