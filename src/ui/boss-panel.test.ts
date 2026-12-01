import { describe, expect, it } from "vitest";
import { BOSS_RESULT_MS } from "./boss-panel";

/**
 * P2 回归：回合制老板选完后，“王总：屏幕挺干净啊。 +90”这类结果台词
 * 原来只停留 260ms，一闪而过读不完；要求至少 800ms。
 */
describe("回合制老板结果可读时长", () => {
  it("结果在面板内停留 ≥ 800ms", () => {
    expect(BOSS_RESULT_MS).toBeGreaterThanOrEqual(800);
  });
});
