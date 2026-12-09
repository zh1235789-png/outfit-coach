// index.html が起動時に例外を出さないことの回帰テスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLoads } from './harness.mjs';

const T = '2026-12-09T07:00:00+09:00';
test('初回起動で例外なく初期化できる', () => {
  const app = assertLoads({ today: T, storage: {} });
  assert.equal(app.$('S.log.length'), 0);
});
test('保存データが壊れていても起動し、元データは退避される', () => {
  const app = assertLoads({ today: T, storage: { 'outfit.v1': 'not json{' } });
  assert.equal(app.$('S.brokenNotice'), true);
  assert.ok(Object.keys(app.__store).some(k => k.startsWith('outfit.v1.broken-')));
});
test('形の違うJSON・壊れた天気や服のキャッシュでも起動する', () => {
  assertLoads({ today: T, storage: { 'outfit.v1': '{"log":1}', 'outfit.wx': '{', 'outfit.wardrobe': '[' } });
  assertLoads({ today: T, storage: { 'outfit.wx': '{"at":1,"hourly":null}', 'outfit.wardrobe': '{"items":[]}' } });
});
test('localStorage が例外を投げても起動する', () => {
  const junk = new Proxy({}, { get: () => { throw new Error('denied'); }, has: () => { throw new Error('denied'); } });
  assertLoads({ today: T, storage: junk });
});
