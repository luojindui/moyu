import { initialState, gain } from "../../src/engine/state";
import { UPGRADES, costOf, effectOf } from "../../src/engine/upgrades";
import { clickPowerOf } from "../../src/engine/actions";
import { formatMoyu } from "../../src/engine/format";

const CPS = 5; // 假设玩家每秒点 5 下（较勤快）

// 自然进度：每秒推进 = 挂机1秒 + 5下点击
let s = gain(initialState(), 1000);
const miles = [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12];
let mi = 0;
let sec = 0;
const bought: Record<string, number> = {};

function snapshot() {
  const cp = clickPowerOf(s);
  const ir = effectOf(s).idleRate;
  const clickShare = (cp * CPS) / (cp * CPS + ir);
  const prices = UPGRADES.map((u) => ({ id: u.id, click: !!u.clickPower, price: costOf(u.id, s.levels[u.id] ?? 0) }));
  const cheapest = prices.reduce((a, b) => (a.price <= b.price ? a : b));
  const cheapestClick = prices.filter((p) => p.click).reduce((a, b) => (a.price <= b.price ? a : b));
  const uiClick = cheapestClick && cp > 0 ? Math.ceil(cheapestClick.price / cp) : 0;
  const lv = UPGRADES.map((u) => `${u.id}:${s.levels[u.id] ?? 0}`).join(" ");
  return `生涯 ${formatMoyu(miles[mi]!).padStart(9)} | 点击力 ${formatMoyu(cp).padStart(8)} | 挂机 ${formatMoyu(ir).padStart(10)}/s | 点击占收入 ${(clickShare * 100).toFixed(2)}% | 最便宜升级 ${formatMoyu(cheapest.price).padStart(9)} | 商店「再戳 ${uiClick.toLocaleString()} 下」\n    等级：${lv}`;
}

console.log(`假设点击 ${CPS} 次/秒。\n=== 自然进度（不转生）===
`);
while (sec < 4000000 && mi < miles.length) {
  let best: { id: string; score: number; price: number } | null = null;
  for (const u of UPGRADES) {
    const lv = s.levels[u.id] ?? 0;
    const price = costOf(u.id, lv);
    const before = u.clickPower ? clickPowerOf(s) : effectOf(s).idleRate;
    const probe = { ...s, levels: { ...s.levels, [u.id]: lv + 1 } };
    const after = u.clickPower ? clickPowerOf(probe) : effectOf(probe).idleRate;
    const gainRate = u.clickPower ? (after - before) * CPS : after - before;
    const score = gainRate / price;
    if (!best || score > best.score) best = { id: u.id, score, price };
  }
  if (!best) break;
  while (s.moyu < best.price && sec < 4000000) {
    s = gain(s, effectOf(s).idleRate + clickPowerOf(s) * CPS);
    sec++;
  }
  if (s.moyu < best.price) break;
  s = { ...s, moyu: s.moyu - best.price, levels: { ...s.levels, [best.id]: (s.levels[best.id] ?? 0) + 1 } };
  bought[best.id] = (bought[best.id] ?? 0) + 1;
  while (mi < miles.length && s.totalEarned >= miles[mi]!) {
    console.log(snapshot());
    mi++;
  }
}
console.log(`\n（模拟 ${sec} 秒 = ${(sec / 3600).toFixed(1)} 小时；不转生最多到 ${formatMoyu(s.totalEarned)}）`);
console.log(`\n买了多少次：${Object.entries(bought).map(([k, v]) => `${k}×${v}`).join(" ")}`);

console.log(`\n=== 点击收入占总收入的比例（不同阶段，假设 5cps）===`);
for (const n of [10, 20, 30, 40, 60, 80, 100, 150, 200]) {
  const st = { ...initialState() };
  const levels: Record<string, number> = {};
  for (const u of UPGRADES) levels[u.id] = n;
  const s2 = { ...st, levels };
  const cp = clickPowerOf(s2);
  const ir = effectOf(s2).idleRate;
  console.log(`全 Lv.${String(n).padStart(3)}：点击 ${formatMoyu(cp).padStart(9)}×5cps = ${formatMoyu(cp * CPS).padStart(11)}/s（占 ${((cp * CPS) / (cp * CPS + ir) * 100).toFixed(2)}%）｜挂机 ${formatMoyu(ir).padStart(13)}/s`);
}
