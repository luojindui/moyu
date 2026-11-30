import { initialState, gain } from "../../src/engine/state";
import { UPGRADES, costOf, effectOf, BASE_IDLE_RATE } from "../../src/engine/upgrades";
import { clickPowerOf } from "../../src/engine/actions";
import { formatMoyu } from "../../src/engine/format";

function stateWith(levels: Record<string, number>) {
  const s = initialState();
  return { ...s, levels: { ...s.levels, ...levels } };
}
function allLevels(n: number) {
  const o: Record<string, number> = {};
  for (const u of UPGRADES) o[u.id] = n;
  return o;
}

console.log("=== A. 升级表结构 ===");
const click = UPGRADES.filter((u) => u.clickPower);
const idle = UPGRADES.filter((u) => u.idleRate);
const clickSum = click.reduce((a, u) => a + (u.clickPower ?? 0), 0);
const idleSum = idle.reduce((a, u) => a + (u.idleRate ?? 0), 0);
console.log(`点击线 ${click.length} 条（基础值 ${click.map((u) => u.clickPower).join("/")}），每级合计 +${clickSum} 点击力`);
console.log(`挂机线 ${idle.length} 条（基础值 ${idle.map((u) => u.idleRate).join("/")}），每级合计 +${idleSum}/秒`);
console.log(`→ 每升一级，挂机产能是点击的 ${(idleSum / clickSum).toFixed(1)} 倍`);
console.log(`工位底薪 BASE_IDLE_RATE = ${BASE_IDLE_RATE}/秒（免费）`);
console.log(`初始点击力 BASE_CLICK_POWER = 1`);

console.log("\n=== B. 同等级：全满点击 vs 全满挂机（无转生/图鉴/天赋）===");
console.log("等级 | 下次椅子价 | 点击力 | 点1下=多少秒挂机 | 挂机/秒 | 戳到下次椅子升级要");
for (const n of [10, 20, 40, 60, 80, 100, 150, 200]) {
  const s = stateWith(allLevels(n));
  const cp = clickPowerOf(s);
  const ir = effectOf(s).idleRate;
  const price = costOf("chair", n);
  console.log(
    `${String(n).padStart(4)} | ${formatMoyu(price).padStart(10)} | ${formatMoyu(cp).padStart(8)} | ${(cp / ir).toExponential(2).padStart(9)} 秒 | ${formatMoyu(ir).padStart(10)}/s | ${(price / cp).toExponential(2)} 下（挂机 ${(price / ir).toFixed(1)} 秒）`,
  );
}

console.log("\n=== C. 自然进度模拟（每秒=挂机1秒+2下点击，贪心买ROI最优）===");
let s = gain(initialState(), 1000);
const miles = [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12];
let mi = 0;
let sec = 0;
while (sec < 4000000 && mi < miles.length) {
  let best: { id: string; score: number; price: number } | null = null;
  for (const u of UPGRADES) {
    const lv = s.levels[u.id] ?? 0;
    const price = costOf(u.id, lv);
    const before = u.clickPower ? clickPowerOf(s) : effectOf(s).idleRate;
    const probe = { ...s, levels: { ...s.levels, [u.id]: lv + 1 } };
    const after = u.clickPower ? clickPowerOf(probe) : effectOf(probe).idleRate;
    const gainRate = u.clickPower ? (after - before) * 2 : after - before;
    const score = gainRate / price;
    if (!best || score > best.score) best = { id: u.id, score, price };
  }
  if (!best) break;
  while (s.moyu < best.price && sec < 4000000) {
    s = gain(s, effectOf(s).idleRate + clickPowerOf(s) * 2);
    sec++;
  }
  if (s.moyu < best.price) break;
  s = { ...s, moyu: s.moyu - best.price, levels: { ...s.levels, [best.id]: (s.levels[best.id] ?? 0) + 1 } };
  while (mi < miles.length && s.totalEarned >= miles[mi]!) {
    const cp = clickPowerOf(s);
    const ir = effectOf(s).idleRate;
    const prices = UPGRADES.map((u) => costOf(u.id, s.levels[u.id] ?? 0));
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    console.log(
      `生涯 ${formatMoyu(miles[mi]!).padStart(9)} | 点击力 ${formatMoyu(cp).padStart(8)} | 挂机 ${formatMoyu(ir).padStart(10)}/s | 点1下=${(cp / ir).toExponential(2)} 秒挂机 | 最便宜升级 ${formatMoyu(minP).padStart(9)}（戳 ${(minP / cp).toExponential(2)} 下）| 最贵 ${formatMoyu(maxP).padStart(9)}`,
    );
    mi++;
  }
}
console.log(`（模拟耗时 ${sec} 秒 ≈ ${(sec / 3600).toFixed(1)} 小时游戏内时间）`);

console.log("\n=== D. 后期天花板（含转生×20 + 图鉴×1.2）===");
for (const n of [50, 100, 200, 300]) {
  const base = stateWith(allLevels(n));
  const st = {
    ...base,
    prestige: 20,
    collected: { quotes: Array.from({ length: 10 }, (_, i) => i), flavors: Array.from({ length: 45 }, (_, i) => i) },
  };
  const cp = clickPowerOf(st);
  console.log(
    `全 Lv.${String(n).padStart(3)}：点击力 ${formatMoyu(cp).padStart(10)} | 挂机 ${formatMoyu(effectOf(st).idleRate).padStart(14)}/s | 下次椅子价 ${formatMoyu(costOf("chair", n)).padStart(12)} | 需戳 ${(costOf("chair", n) / cp).toExponential(2)} 下`,
  );
}

console.log("\n=== E. 商店 UI 会显示什么 ===");
console.log("shop.ts 逻辑：点击类升级买不起时显示「再戳 N 下」，N = ceil((价格-余额)/点击力)");
for (const n of [40, 60, 80, 100]) {
  const st = { ...stateWith({ ...allLevels(n), chair: n }), moyu: 0 };
  const cp = clickPowerOf(st);
  const price = costOf("chair", n);
  console.log(`  Lv.${n} 椅子：价格 ${formatMoyu(price)} / 点击力 ${formatMoyu(cp)} → 界面显示「再戳 ${Math.ceil(price / cp).toLocaleString()} 下」`);
}
