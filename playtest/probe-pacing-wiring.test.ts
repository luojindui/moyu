import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * 用户反馈回归守卫：商店不能再出现「再戳 289 万下」这类文案；后期硬墙要提示转生。
 * 这里做接线守卫（防止 UI 又改回直接拼字符串），具体数值逻辑由 pacing.test.ts 覆盖。
 */
describe("节奏文案接线守卫（A+D）", () => {
  it("商店剩余文案走 affordanceText（不是自己拼「再戳」）", () => {
    const shop = readFileSync("src/ui/shop.ts", "utf8");
    expect(shop).toContain("affordanceText");
    expect(shop).not.toMatch(/remain\.textContent\s*=\s*u\.clickPower/);
  });

  it("HUD 转生提示使用 prestigeAdvice（后期显示「该转生了」）", () => {
    const hud = readFileSync("src/ui/hud.ts", "utf8");
    expect(hud).toContain("prestigeAdvice");
    expect(hud).toContain("该转生了");
    expect(hud).toContain("prestige-hint");
  });

  it("主循环在后期给出转生建议 toast（含预计时间与点数）", () => {
    const main = readFileSync("src/main.ts", "utf8");
    expect(main).toContain("prestigeAdvice");
    expect(main).toContain("建议转生");
    expect(main).toContain("formatDuration(adv.secondsToNext)");
  });

  it("日报转生区块显示攒钱节奏（转生前/后对比）", () => {
    const journal = readFileSync("src/ui/journal.ts", "utf8");
    expect(journal).toContain("secondsToNextAfter");
  });
});
