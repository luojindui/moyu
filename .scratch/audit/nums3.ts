import { initialState } from "../../src/engine/state";
import { UPGRADES, costOf, effectOf } from "../../src/engine/upgrades";
import { clickPowerOf } from "../../src/engine/actions";
import { prestigeMultiplier, prestigeGain } from "../../src/engine/prestige";
import { formatMoyu } from "../../src/engine/format";

function atLevel(n: number, prestige = 0) {
  const levels: Record<string, number> = {};
  for (const u of UPGRADES) levels[u.id] = n;
  return { ...initialState(), levels, prestige };
}

console.log("=== 转生前后：下次升级要等多久（挂机口径）===");
console.log("全 Lv | 转生点数 | 倍率 | 点击力 | 挂机/秒 | 最便宜升级 | 挂机要等 | 需戳");
for (const n of [100, 120, 140, 150, 160, 180, 200]) {
  for (const p of [0, 20]) {
    const s = atLevel(n, p);
    const mult = prestigeMultiplier(p);
    // 注意：真实转生会把等级 ×0.8，这里先看"同一等级下"倍率的影响
    const cp = clickPowerOf(s);
    const ir = effectOf(s).idleRate;
    const prices = UPGRADES.map((u) => costOf(u.id, s.levels[u.id] ?? 0));
    const minP = Math.min(...prices);
    console.log(
      `${String(n).padStart(4)} | ${String(p).padStart(3)} | ×${mult.toFixed(2).padStart(5)} | ${formatMoyu(cp).padStart(9)} | ${formatMoyu(ir).padStart(12)}/s | ${formatMoyu(minP).padStart(10)} | ${(minP / ir).toFixed(0).padStart(9)} 秒 | ${(minP / cp).toExponential(2)}`,
    );
  }
}

console.log("\n=== 真实转生：Lv.150 转生后（等级×0.8→120）===");
const before = atLevel(150, 0);
const afterLevel = Math.floor(150 * 0.8);
const after = atLevel(afterLevel, 20);
for (const [name, s] of [["转生前", before], ["转生后", after]] as const) {
  const ir = effectOf(s).idleRate;
  const cp = clickPowerOf(s);
  const minP = Math.min(...UPGRADES.map((u) => costOf(u.id, s.levels[u.id] ?? 0)));
  console.log(`${name}：等级 ${s.levels.coffee} | 挂机 ${formatMoyu(ir)}/s | 点击 ${formatMoyu(cp)} | 最便宜升级 ${formatMoyu(minP)} | 挂机攒一次 ${(minP / ir).toFixed(1)} 秒`);
}

console.log("\n=== 每级价格/产能增长（看墙有多陡）===");
console.log("等级 | 椅子价 | 椅子点击力 | 挂机总和/秒 | 每升1级价格/产能比");
let prevRatio = 0;
for (const n of [10, 20, 40, 60, 80, 100, 120, 140, 150, 160, 180, 200]) {
  const s = atLevel(n);
  const price = costOf("chair", n);
  const ir = effectOf(s).idleRate;
  const cp = clickPowerOf(s);
  const ratio = price / ir;
  const grow = prevRatio ? (ratio / prevRatio) : 0;
  console.log(`${String(n).padStart(4)} | ${formatMoyu(price).padStart(12)} | ${formatMoyu(cp).padStart(10)} | ${formatMoyu(ir).padStart(12)} | ${prevRatio ? `×${grow.toFixed(2)}` : "-"}`);
  prevRatio = ratio;
}

console.log("\n=== 转生点数的边际收益（每点 +75% 线性）===");
for (const p of [0, 1, 5, 10, 20]) console.log(`  ${String(p).padStart(2)} 点 → 总倍率 ×${prestigeMultiplier(p).toFixed(2)}`);
console.log(`  转生点数公式上限 20 点（本局累计 / (1e8×当前倍率))^0.4 ×3，封顶 20`);
console.log(`  prestigeGain 示例：runEarned=1e12, prestige=0 → ${prestigeGain(1e12, 0)} 点`);
