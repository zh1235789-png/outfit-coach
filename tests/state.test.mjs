// 着た記録・洗濯・同期のマージ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLoads, norm } from './harness.mjs';

const T = '2026-12-09T07:00:00+09:00';

test('着た記録は同じ日なら置き換え、取り消せる', () => {
  const app = assertLoads({ today: T });
  app.setWorn('2026-12-09', ['a', 'b'], 'work');
  app.setWorn('2026-12-09', ['c'], 'date');
  assert.deepEqual(norm(app.$('S.log.map(e => [e.date, e.items])')), [['2026-12-09', ['c']]]);
  app.unsetWorn('2026-12-09');
  assert.equal(app.$('S.log.length'), 0);
  assert.ok(app.$('S.deleted["log:2026-12-09"]') > 0);
});

test('保存して開き直しても記録が残る', () => {
  const app = assertLoads({ today: T });
  app.setWorn('2026-12-09', ['a'], 'work'); app.markWashed('a', '2026-12-09'); app.save();
  const app2 = assertLoads({ today: T, storage: app.__store });
  assert.equal(app2.$('S.log.length'), 1);
  assert.equal(app2.$('S.washed.a'), '2026-12-09');
});

test('同期：日ごとに新しい方を採り、消した記録は生き返らない', () => {
  const app = assertLoads({ today: T });
  app.setWorn('2026-12-07', ['mine'], 'work');
  app.$('S.log[0].updated = 100');
  app.setWorn('2026-12-08', ['x'], 'work');
  app.unsetWorn('2026-12-08');
  const remote = { app: 'outfit-coach', v: 1, washed: { a: '2026-12-05' }, washedAt: { a: 5 }, days: {}, deleted: {},
    log: [{ date: '2026-12-07', items: ['theirs'], updated: 200 }, { date: '2026-12-06', items: ['old'], updated: 50 }, { date: '2026-12-08', items: ['x'], updated: 1 }] };
  assert.equal(app.mergeRemote(remote), true);
  assert.deepEqual(norm(app.$('S.log.map(e => [e.date, e.items[0]])')), [['2026-12-06', 'old'], ['2026-12-07', 'theirs']]);
  assert.equal(app.$('S.washed.a'), '2026-12-05');
});

test('同期：相手が空・別アプリなら何もしない', () => {
  const app = assertLoads({ today: T });
  app.setWorn('2026-12-07', ['mine'], 'work');
  assert.equal(app.mergeRemote(null), false);
  assert.equal(app.mergeRemote({ app: 'kitchen-recipes', log: [], washed: {} }), false);
  assert.equal(app.$('S.log.length'), 1);
});

test('洗った日は後で押した方が残る', () => {
  const app = assertLoads({ today: T });
  app.markWashed('a', '2026-12-09');
  app.mergeRemote({ app: 'outfit-coach', log: [], washed: { a: '2026-12-01', b: '2026-12-02' }, washedAt: { a: 1, b: 1 } });
  assert.equal(app.$('S.washed.a'), '2026-12-09');
  assert.equal(app.$('S.washed.b'), '2026-12-02');
});

test('朝に洗ってからその日に着た分は数える', () => {
  const app = assertLoads({ today: T });
  const item = { id: 'a', wash: 1, cat: 'mid' };
  app.markWashed('a', '2026-12-09');
  const at = app.$('S.washedAt.a');
  const before = [{ date: '2026-12-09', items: ['a'], updated: at - 1000 }];
  const after = [{ date: '2026-12-09', items: ['a'], updated: at + 1000 }];
  assert.equal(app.isDirty(item, before, app.$('S.washed'), app.$('S.washedAt')), false);
  assert.equal(app.isDirty(item, after, app.$('S.washed'), app.$('S.washedAt')), true);
});

test('自分で選ぶ画面は種類ごとに1つだけ', () => {
  const app = assertLoads({ today: T, storage: { 'outfit.wardrobe': JSON.stringify({ items: [
    { id: 'p1', cat: 'bottom' }, { id: 'p2', cat: 'bottom' }, { id: 't1', cat: 'base' }] }) } });
  const sel = new Set();
  app.togglePick(sel, 'p1'); app.togglePick(sel, 't1'); app.togglePick(sel, 'p2');
  assert.deepEqual([...sel].sort(), ['p2', 't1']);
  app.togglePick(sel, 'p2');
  assert.deepEqual([...sel], ['t1']);
});

test('days・deleted が壊れたJSONを取り込んでも用途の切り替えができる（Codex指摘）', () => {
  const app = assertLoads({ today: T });
  assert.equal(app.importJson(JSON.stringify({ log: [], washed: {}, days: null, deleted: 3, washedAt: [] })), '');
  assert.doesNotThrow(() => app.setDayPref('2026-12-09', { mode: 'date' }));
  assert.equal(app.$('S.days["2026-12-09"].mode'), 'date');
  assert.equal(app.mergeRemote({ app: 'outfit-coach', log: [], washed: {}, days: [], washedAt: 'x' }), true);
  assert.doesNotThrow(() => app.setDayPref('2026-12-10', { drink: true }));
});
