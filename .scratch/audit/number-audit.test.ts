import { describe, it } from "vitest";
import { initialState, gain } from "../../src/engine/state";
import { UPGRADES, costOf, effectOf, stationIdleOf } from "../../src/engine/upgrades";
import { clickPowerOf } from "../../src/engine/actions";
import { formatMoyu } from "../../src/engine/format";

const L = (n: number) => n;

function stateWith(levels: Record<string, number>) {
  let s = initialState();
  s = { ...s, levels: { ...s.levels, ...levels } };
  return s;
}

function allLevels(n: number) {
  const o: Record<string, number> = {};
  for (const u of UPGRADES) o[u.id] = n;
  return o;
}

describe("后期数值核实", () => {
  it("打印：点击线 vs 挂机线的缩放对比", () => {
    console.log("\n=== A. 三条点击升级 vs 六条挂机升级的基础值 ===");
    const click = UPGRADES.filter((u) => u.clickPower);
    const idle = UPGRADES.filter((u) => u.idleRate);
    const clickSum = click.reduce((a, u) => a + (u.clickPower ?? 0), 0);
    const idleSum = idle.reduce((a, u) => a + (u.idleRate ?? 0), 0);
    console.log(`点击线 ${click.length} 条，每级基础点击力合计 = ${clickSum}`);
    console.log(`挂机线 ${idle.length} 条，每级基础挂机/秒合计 = ${idleSum}`);
    console.log(`→ 每升 1 级，挂机产能是点击的 ${(idleSum / clickSum).toFixed(1)} 倍`);

    console.log("\n=== B. 同等级下：全点满点击 vs 全点满挂机（无转生/图鉴）===");
    console.log("等级 | 下次点击价(椅子) | 点击力 | 戳1下占挂机秒数 | 挂机/秒 | 戳满一次升级需要");
    for (const n of [10, 20, 40, 60, 80, 100, 150, 200]) {
      const s = stateWith(allLevels(n));
      const cp = clickPowerOf(s);
      const ir = effectOf(s).idleRate;
      const price = costOf("chair", n);
      const clicksNeeded = price / cp;
      const idleSeconds = price / ir;
      console.log(
        `${L(n)} | ${formatMoyu(price)} | ${formatMoyu(cp)} | ${(cp / ir).toExponential(2)} 秒 | ${formatMoyu(ir)}/s | ${clicksNeeded.toExponential(2)} 下 (挂机 ${idleSeconds.toFixed(1)} 秒)`,
      );
    }
  });

  it("打印：自然进度中「点击力 vs 下一次升级价」", () => {
    console.log("\n=== C. 自然进度模拟（贪心买 ROI 最优升级）===");
    let s = initialState();
    s = gain(s, 1000);
    const rows: string[] = [];
    let lastMile = 0;
    const miles = [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12];
    let step = 0;
    while (step < 200000 && lastMile < miles.length) {
      // 找 ROI 最优（挂机每秒增量/价格；点击按 2cps 折算）
      let best: { id: string; score: number; price: number } | null = null;
      for (const u of UPGRADES) {
        const lv = s.levels[u.id] ?? 0;
        const price = costOf(u.id, lv);
        const before = u.clickPower ? clickPowerOf(s) : effectOf(s).idleRate;
        const probe = { ...s, levels: { ...s.levels, [u.id]: lv + 1 } };
        const after = u.clickPower ? clickPowerOf(probe) : effectOf(probe).idleRate;
        const gainRate = u.clickPower ? (after - before) * 2 : after - before; // 点击按 2cps
        const score = gainRate / price;
        if (!best || score > best.score) best = { id: u.id, score, price };
      }
      if (!best) break;
      // 如果买不起，先用点击+挂机攒（模拟时间推进）
      while (s.moyu < best.price && step < 200000) {
        s = gain(s, effectOf(s).idleRate * 1 + clickPowerOf(s) * 2); // 1 秒 = 挂机1秒 + 2下点击
        step++;
      }
      if (s.moyu < best.price) break;
      s = { ...gain(s, 0), moyu: s.moyu - best.price, levels: { ...s.levels, [best.id]: (s.levels[best.id] ?? 0) + 1 } };
      while (lastMile < miles.length && s.totalEarned >= miles[lastMile]!) {
        const cp = clickPowerOf(s);
        const ir = effectOf(s).idleRate;
        const prices = UPGRADES.map((u) => costOf(u.id, s.levels[u.id] ?? 0));
        const minPrice = Math.min(...prices);
        const maxPrice = Math.max(...prices);
        rows.push(
          `生涯 ${formatMoyu(miles[lastMile]!)} | 点击力 ${formatMoyu(cp)} | 挂机 ${formatMoyu(ir)}/s | 点1下=${(cp / ir).toExponential(2)}秒挂机 | 最便宜升级 ${formatMoyu(minPrice)} | 最贵 ${formatMoyu(maxPrice)} | 戳最便宜那项需 ${(minPrice / cp).toExponential(2)} 下`,
        );
        lastMile++;
      }
    }
    rows.forEach((r) => console.log(r));
    console.log(`（模拟用了 ${step} 步/秒）`);
  });

  it("打印：后期倍率下点击力的天花板", () => {
    console.log("\n=== D. 点击力天花板（含转生×20 / 图鉴×1.2）===");
    for (const n of [50, 100, 200, 300]) {
      const base = stateWith(allLevels(n));
      const s = { ...base, prestige: 20 };
      s.collected = { quotes: Array.from({ length: 10 }, (_, i) => i), flavors: Array.from({ length: 45 }, (_, i) => i) };
      console.log(
        `全 Lv.${n}：点击力 ${formatMoyu(clickPowerOf(s))} | 挂机 ${formatMoyu(effectOf(s).idleRate)}/s | 下次椅子价 ${formatMoyu(costOf("chair", n))} | 需戳 ${(costOf("chair", n) / clickPowerOf(s)).toExponential(2)} 下`,
      );
    }
    console.log(`\n工位底薪 BASE_IDLE_RATE=${stationIdleOf(initialState())}（无升级时）`);
  });
});
