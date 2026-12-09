// 今日の服の提案を JSON で標準出力に書く（デイリーホームの build から呼ぶ）。
// ルールは index.html の関数をそのまま使う（二重に書かない）。
//   node tools/suggest.mjs [--date YYYY-MM-DD] [--drink] [--mode work|holiday|date] [--state 記録JSONのパス] [--n 3]
// --state を渡すと着た記録・洗った日を見て点数をつける（Gist の outfit-coach.json の中身）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };

const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
const src = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n;\n');
// ルール部分（保存の手前まで）だけを評価する。画面・同期のコードは動かさない
const cut = src.indexOf('// ================= 保存');
if (cut < 0) throw new Error('index.html のルール部分が見つかりません');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(src.slice(0, cut) + '\n;globalThis.__api = { summarizeWeather, outHours, suggest, applyFirsts, rainExcluded, outfitLines, ymd, defaultMode, MODES };', ctx);
const A = ctx.__api;

const W = JSON.parse(readFileSync(join(here, '..', 'wardrobe.json'), 'utf8'));
let state = { log: [], washed: {}, days: {} };
const sp = opt('--state');
if (sp) { try { const s = JSON.parse(readFileSync(sp, 'utf8')); if (s && Array.isArray(s.log)) state = Object.assign(state, s); } catch (e) { /* 記録なしで続ける */ } }

const date = opt('--date') || A.ymd(new Date());
const day = (state.days && state.days[date]) || {};
const drink = args.includes('--drink') || !!day.drink;
const mode = opt('--mode') || day.mode || A.defaultMode(date);
const n = +(opt('--n') || 3);

const url = 'https://api.open-meteo.com/v1/forecast?latitude=35.70&longitude=139.76&hourly=temperature_2m,precipitation_probability,wind_speed_10m&wind_speed_unit=ms&timezone=Asia%2FTokyo&forecast_days=3';
const res = await fetch(url);
if (!res.ok) { console.error('天気を取れませんでした: HTTP ' + res.status); process.exit(1); }
const hourly = (await res.json()).hourly;
const wx = A.summarizeWeather(hourly, date, A.outHours(date, drink));
if (!wx) { console.error('その日の予報がありません: ' + date); process.exit(1); }
A.applyFirsts(W, state.firsts);   // アプリで切り替えた一軍（まだノートに書き戻していない分）
const sugs = A.suggest(W, { wx, mode, log: state.log.filter(e => e.date !== date), washed: state.washed || {}, washedAt: state.washedAt || {}, date });
const worn = state.log.find(e => e.date === date);
console.log(JSON.stringify({
  date, mode, modeLabel: A.MODES[mode], drink, weather: wx,
  rainExcluded: A.rainExcluded(W, wx).map(x => x.name),
  worn: worn ? worn.items.map(id => (W.items.find(x => x.id === id) || { name: id }).name) : null,
  suggestions: sugs.slice(0, n).map(r => ({ score: r.score, warmth: r.warmth, lines: A.outfitLines(r), why: r.why.filter(w => w[1]).map(w => w[0] + ' ' + (w[1] > 0 ? '+' : '') + w[1]) })),
}, null, 1));
