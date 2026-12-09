// コーデのルール（気温・雨・色・用途・洗濯）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertLoads, norm } from './harness.mjs';

const W = JSON.parse(readFileSync(new URL('../wardrobe.json', import.meta.url), 'utf8'));
const T = '2026-12-09T07:00:00+09:00';
const app = assertLoads({ today: T });
const D = '2026-12-09'; // 水曜

// 1日ぶんの hourly を作る（気温は時刻→値の関数）
function hourly(date, temp, { rain = 0, wind = 1 } = {}) {
  const time = [], t = [], p = [], w = [];
  for (let h = 0; h < 24; h++) { time.push(date + 'T' + String(h).padStart(2, '0') + ':00'); t.push(temp(h)); p.push(rain); w.push(wind); }
  return { time, temperature_2m: t, precipitation_probability: p, wind_speed_10m: w };
}
const wx = (temp, opt, drink) => app.summarizeWeather(hourly(D, temp, opt), D, app.outHours(D, drink));
const top = (ctx) => app.suggest(W, Object.assign({ mode: 'work', log: [], washed: {}, date: D }, ctx))[0];
const ids = r => norm(r.ids);

test('気温ごとの暖かさの目安', () => {
  assert.deepEqual([25, 22, 18, 12, 10, 7, 6, 0].map(t => app.needFor(t)), [1, 1, 3, 4, 6, 6, 8, 8]);
});

test('出る・帰る時間は平日8→18、休日10→18、飲み会は23時帰り', () => {
  assert.deepEqual(norm(app.outHours('2026-12-09', false)), { dep: 8, ret: 18 });
  assert.deepEqual(norm(app.outHours('2026-12-12', false)), { dep: 10, ret: 18 });
  assert.deepEqual(norm(app.outHours('2026-12-09', true)), { dep: 8, ret: 23 });
});

test('天気のまとめ：朝と帰りの低い方で決め、雨・風・寒暖差を見る', () => {
  const w = wx(h => (h === 8 ? 6 : h === 18 ? 9 : h === 14 ? 13 : 8), { rain: 60, wind: 6 });
  assert.equal(w.low, 6); assert.equal(w.high, 13); assert.equal(w.swing, 7);
  assert.equal(w.rain, true); assert.equal(w.windy, true);
  assert.equal(w.need, 9); // 6℃→8、風で+1
  const night = wx(h => (h >= 21 ? 3 : 10), {}, true);
  assert.equal(night.ret, 3); assert.equal(night.need, 8);
  assert.equal(app.summarizeWeather(hourly('2026-12-10', () => 5), D, { dep: 8, ret: 18 }), null);
  assert.equal(app.summarizeWeather(null, D, { dep: 8, ret: 18 }), null);
});

test('寒い日は暖かさが目安以上になる', () => {
  const r = top({ wx: wx(() => 4) });
  assert.ok(r.warmth >= 8, '暖かさ ' + r.warmth);
  assert.ok(r.o.outer, '上着あり');
});

test('暖かい日は上着なしか軽い組み合わせ', () => {
  const r = top({ wx: wx(() => 24) });
  assert.ok(r.warmth <= 3, '暖かさ ' + r.warmth);
});

test('雨の日は雨×の服（VANS・Lee・カバーオール）を出さない', () => {
  const all = app.suggest(W, { wx: wx(() => 10, { rain: 80 }), mode: 'holiday', log: [], washed: {}, date: D });
  const ng = W.items.filter(x => x.rain === 'ng').map(x => x.id);
  assert.ok(ng.length >= 3);
  for (const r of all) for (const id of ng) assert.ok(!r.ids.includes(id), id);
  assert.equal(app.rainExcluded(W, wx(() => 10, { rain: 80 })).length, ng.length);
  assert.equal(app.rainExcluded(W, wx(() => 10, { rain: 10 })).length, 0);
});

test('デート・食事の日はきれいめ（ローファー）が上に来る', () => {
  const r = top({ wx: wx(() => 10), mode: 'date' });
  assert.equal(r.o.shoes.id, 'loafer-adidas-black');
});

test('寒暖差が大きい日は脱いで持てる上着に加点', () => {
  const r = top({ wx: wx(h => (h === 8 || h === 18 ? 8 : 16)) });
  assert.ok(r.why.some(w => /寒暖差/.test(w[0])), JSON.stringify(r.why));
});

test('昨日着た服・洗濯待ちの服は点が下がる', () => {
  const ctx = { wx: wx(() => 10) };
  const first = top(ctx);
  const log = [{ date: '2026-12-08', items: first.ids }];
  const next = top(Object.assign({ log }, ctx));
  assert.notDeepEqual(ids(next), ids(first));
  // パンツは洗う目安の回数を着たら洗濯待ち。肌着は回数を数えない
  const pants = W.items.find(x => x.id === 'pants-uniqlo-brown'); // 目安3回
  const worn3 = ['2026-12-01', '2026-12-02', '2026-12-03'].map(date => ({ date, items: [pants.id] }));
  assert.equal(app.isDirty(pants, worn3.slice(0, 2), {}), false);
  assert.equal(app.isDirty(pants, worn3, {}), true);
  assert.equal(app.isDirty(pants, worn3, { [pants.id]: '2026-12-03' }), false);
  assert.equal(app.wearsSinceWash(pants.id, worn3, { [pants.id]: '2026-12-01' }), 2);
  const base = first.o.base;
  assert.equal(app.isDirty(base, [{ date: '2026-12-01', items: [base.id] }, { date: '2026-12-02', items: [base.id] }], {}), false);
});

test('色の相性：紺×茶は加点、紺×インディゴは減点', () => {
  const get = id => W.items.find(x => x.id === id);
  const ctx = { wx: null, mode: 'holiday', log: [], washed: {}, date: D };
  const o1 = { base: get('cutsew-labo-navy'), mid: null, outer: null, bottom: get('pants-uniqlo-brown'), shoes: get('nb996-gtx-gray') };
  const o2 = Object.assign({}, o1, { bottom: get('denim-lee191z') });
  const s1 = app.scoreOutfit(W, o1, ctx), s2 = app.scoreOutfit(W, o2, ctx);
  assert.ok(s1.why.some(w => w[0] === '紺×茶' && w[1] === 2));
  assert.ok(s2.why.some(w => w[0] === '紺×インディゴ' && w[1] === -1));
});

test('同じ上半身・パンツで靴だけ違う案はまとめる', () => {
  const all = app.suggest(W, { wx: wx(() => 10), mode: 'work', log: [], washed: {}, date: D });
  const keys = all.map(r => [r.o.base.id, r.o.mid && r.o.mid.id, r.o.outer && r.o.outer.id, r.o.bottom.id].join('|'));
  assert.equal(new Set(keys).size, keys.length);
});

test('寒い日は上着を脱いでも寒くない（肌着＋中が目安以上）', () => {
  for (const t of [4, 9, 14]) {
    const r = top({ wx: wx(() => t) });
    const inner = r.o.base.warmth + (r.o.mid ? r.o.mid.warmth : 0);
    assert.ok(inner >= app.innerNeedFor(app.needFor(t)), t + '℃: 中の暖かさ ' + inner);
  }
});

test('雨の日は革のローファーより防水の靴が上に来る（仕事の日）', () => {
  const r = top({ wx: wx(() => 10, { rain: 90 }) });
  // 防水の靴（NB 996 GTX・HOKA ANAPAKA GTX）のどれか。ローファーは雨だと減点
  assert.equal(r.o.shoes.rain, 'ok');
  assert.notEqual(r.o.shoes.id, 'loafer-adidas-black');
});

test('最初の3案は点差が3点以内ならパンツを変える', () => {
  const all = app.suggest(W, { wx: wx(() => 10), mode: 'work', log: [], washed: {}, date: D });
  const b = all.slice(0, 3).map(r => r.o.bottom.id);
  assert.ok(new Set(b).size >= 2, b.join());
  assert.equal(all.length, new Set(all.map(r => r.ids.join())).size);
});

test('用途の向き：仕事向きの服は仕事の日だけ加点', () => {
  const get = id => W.items.find(x => x.id === id);
  const t = get('tee-uq-dryex-black');
  assert.deepEqual(norm(t.for), ['work']);
  const o = { base: t, mid: null, outer: null, bottom: get('pants-uniqlo-brown'), shoes: get('nb996-gtx-gray') };
  const base = { wx: null, log: [], washed: {}, date: D };
  const w = app.scoreOutfit(W, o, Object.assign({ mode: 'work' }, base));
  const h = app.scoreOutfit(W, o, Object.assign({ mode: 'holiday' }, base));
  assert.ok(w.why.some(x => /仕事向き/.test(x[0]) && x[1] === 1));
  assert.ok(!h.why.some(x => /向き/.test(x[0])));
});

test('肌着は洗濯タブに出さず、何回着ても洗濯待ちにならない（昨日着た分の減点は残る）', () => {
  for (const x of W.items) assert.equal(app.tracksWash(x), x.cat !== 'base' && !!x.wash, x.id);
  const first = top({ wx: wx(() => 10) });
  const log = [{ date: '2026-12-08', items: first.ids }];
  const again = app.scoreOutfit(W, first.o, { wx: wx(() => 10), mode: 'work', log, washed: {}, date: D });
  assert.ok(!again.dirty.includes(first.o.base.id));
  assert.ok(again.why.some(w => w[0] === first.o.base.name + 'は昨日も'));
});

test('服タブ：種類ごとに分け、一軍を先に並べる', () => {
  const all = app.closetGroups(W.items, 'all');
  assert.deepEqual(norm(all.map(g => g.cat)), ['base', 'mid', 'outer', 'bottom', 'shoes']);
  assert.equal(all.reduce((t, g) => t + g.items.length, 0), W.items.length);
  const bottoms = app.closetGroups(W.items, 'bottom');
  assert.equal(bottoms.length, 1);
  const firstFlags = bottoms[0].items.map(x => !!x.first);
  assert.equal(firstFlags.indexOf(false) === -1 || firstFlags.slice(firstFlags.indexOf(false)).every(f => !f), true);
  assert.match(app.closetMeta(W.items.find(x => x.id === 'tee-uq-dryex-black')), /仕事向き/);
});

test('気温の条件：ドライEXのTは最高20℃未満の日は出ない、暑い日は出る', () => {
  const dry = x => /dryex/.test(x.o.base.id);
  const cold = app.suggest(W, { wx: wx(() => 10), mode: 'work', log: [], washed: {}, date: D });
  assert.ok(cold.length && !cold.some(dry));
  const hot = app.suggest(W, { wx: wx(() => 27), mode: 'work', log: [], washed: {}, date: D });
  assert.ok(hot.some(dry));
  assert.equal(app.fitsTemp({ minHigh: 20 }, null), true);
});

test('肌着と中の服の色：同じ系統は-2、黒×黒は-1、明るさの差がある組み合わせは+0.5', () => {
  const g = id => W.items.find(x => x.id === id);
  const sc = (b, m) => app.scoreOutfit(W, { base: g(b), mid: g(m), outer: null, bottom: g('pants-uniqlo-brown'), shoes: g('nb996-gtx-gray') }, { wx: null, mode: 'holiday', log: [], washed: {}, date: D }).why;
  assert.ok(sc('henley-hanes-gray', 'knit-uq-milano-gray').some(w => /同じ色（グレー）/.test(w[0]) && w[1] === -2));
  assert.ok(sc('tee-uniqlo-black', 'knit-muji-black').some(w => /肌着も中の服も黒/.test(w[0]) && w[1] === -1));
  assert.ok(sc('cutsew-labo-navy', 'knit-uq-milano-gray').some(w => /襟元に紺がのぞく/.test(w[0]) && w[1] === 0.5));
});

test('服が多くても提案は速く、上位200案に絞り、先に求めた昨日・洗濯待ちと1件ずつ数えた点が同じ', () => {
  const log = [{ date: '2026-12-08', items: ['knit-muji-black', 'pants-874-charcoal'] },
    { date: '2026-12-07', items: ['pants-874-charcoal', 'sweat-rw-black'] }, { date: '2026-12-06', items: ['pants-874-charcoal'] }];
  const ctx = { wx: wx(() => 9), mode: 'work', log, washed: {}, date: D };
  const t0 = Date.now();
  const list = app.suggest(W, ctx);
  assert.ok(Date.now() - t0 < 3000, '提案に時間がかかりすぎ');
  assert.ok(list.length > 0 && list.length <= 200);
  for (const r of list.slice(0, 20)) assert.equal(app.scoreOutfit(W, r.o, ctx).score, r.score);
});

test('洗濯タブの洗い方：一軍で洗い方のある服だけ、肌着や靴も含めて種類の順に出る', () => {
  const list = app.careItems(W.items);
  assert.ok(list.length > 0);
  assert.ok(list.every(x => x.first && x.care && x.care.how));
  assert.ok(list.some(x => x.cat === 'base') && list.some(x => x.cat === 'shoes'));
  const order = ['base', 'mid', 'outer', 'bottom', 'shoes'];
  for (let i = 1; i < list.length; i++) assert.ok(order.indexOf(list[i - 1].cat) <= order.indexOf(list[i].cat));
  assert.equal(app.careItems([{ id: 'a', first: false, care: { how: 'x' } }, { id: 'b', first: true }]).length, 0);
  // 公開されるのでノートの強調記号やidの印は残さない
  for (const x of list) for (const v of Object.values(x.care)) assert.ok(!/<!--|\*\*/.test(v), x.id);
});
