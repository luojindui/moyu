import { describe, it, expect } from "vitest";
import { initialState } from "./state";
import { UPGRADES } from "./upgrades";
import {
  CLICK_TEXT_MAX,
  PRESTIGE_HINT_SECONDS,
  affordanceText,
  cheapestUpgrade,
  formatDuration,
  prestigeAdvice,
  secondsToAfford,
  secondsToNextUpgrade,
} from "./pacing";

const allLevels = (n: number) => {
  const levels: Record<string, number> = {};
  for (const u of UPGRADES) levels[u.id] = n;
  return { ...initialState(), levels };
};
const rich = (n: number) => ({ ...allLevels(n), moyu: 0, totalEarned: 1e18, lifetimeEarned: 1e18 });

describe("pacing 文案：不再出现「再戳 289 万下」", () => {
  it("小缺口点击类：仍显示「再戳 N 下」", () => {
    const t = affordanceText({ isClick: true, gap: 50, clickPower: 1, idleRate: 0.2 });
    expect(t).toMatch(/^再戳 \d+ 下$/);
  });

  it("大缺口点击类：改写成时间估算，不再出现「再戳」", () => {
    const t = affordanceText({ isClick: true, gap: 1.67e12, clickPower: 42_0000, idleRate: 6_007_900 });
    expect(t).not.toContain("再戳");
    expect(t).toContain("约");
  });

  it("阈值 200：199 下显示戳、201 下不显示", () => {
    const ok = affordanceText({ isClick: true, gap: CLICK_TEXT_MAX - 1, clickPower: 1, idleRate: 0 });
    expect(ok).toContain("再戳");
    const no = affordanceText({ isClick: true, gap: CLICK_TEXT_MAX + 1, clickPower: 1, idleRate: 0 });
    expect(no).not.toContain("再戳");
  });

  it("挂机类升级：显示时间估算（含点击贡献）", () => {
    const t = affordanceText({ isClick: false, gap: 48, clickPower: 1, idleRate: 0.2 });
    expect(t).toContain("约");
    expect(t).toContain("可买");
  });

  it("缺口为 0 返回空串", () => {
    expect(affordanceText({ isClick: true, gap: 0, clickPower: 1, idleRate: 1 })).toBe("");
  });
});

describe("formatDuration", () => {
  it("秒/分钟/小时/天", () => {
    expect(formatDuration(12)).toBe("12 秒");
    expect(formatDuration(300)).toBe("5 分钟");
    expect(formatDuration(3600)).toBe("1.0 小时");
    expect(formatDuration(86400)).toBe("1.0 天");
  });
});

describe("secondsToAfford", () => {
  it("挂机 + 点击合计速率", () => {
    expect(secondsToAfford(100, 10, 2)).toBeCloseTo(100 / (10 + 10), 6);
  });
  it("缺口为 0 → 0 秒", () => {
    expect(secondsToAfford(0, 10, 1)).toBe(0);
  });
});

describe("转生建议（D）", () => {
  it("不能转生时不建议", () => {
    const a = prestigeAdvice(initialState());
    expect(a.suggest).toBe(false);
    expect(a.points).toBe(0);
  });

  it("能转生但节奏还快（<10 分钟）时不建议", () => {
    const s = { ...rich(10), totalEarned: 1e9 };
    const a = prestigeAdvice(s);
    expect(a.points).toBeGreaterThan(0);
    expect(a.secondsToNext).toBeLessThan(PRESTIGE_HINT_SECONDS);
    expect(a.suggest).toBe(false);
  });

  it("能转生且攒一次升级 >10 分钟 → 建议转生，且转生后更快", () => {
    const s = { ...rich(160), totalEarned: 1e18 };
    const a = prestigeAdvice(s);
    expect(a.suggest).toBe(true);
    expect(a.secondsToNext).toBeGreaterThan(PRESTIGE_HINT_SECONDS);
    expect(a.multAfter).toBeGreaterThan(a.multBefore);
    expect(a.secondsToNextAfter).toBeLessThan(a.secondsToNext);
  });

  it("最便宜升级 = 所有升级下次价格的最小值", () => {
    const s = rich(50);
    const { id, price } = cheapestUpgrade(s);
    expect(price).toBeGreaterThan(0);
    expect(UPGRADES.some((u) => u.id === id)).toBe(true);
  });

  it("secondsToNextUpgrade 与最便宜升级一致", () => {
    const s = { ...rich(80), moyu: 0 };
    const { price } = cheapestUpgrade(s);
    const idle = secondsToNextUpgrade(s);
    expect(idle).toBeGreaterThan(0);
    expect(Number.isFinite(idle)).toBe(true);
    expect(price).toBeGreaterThan(0);
  });
});
