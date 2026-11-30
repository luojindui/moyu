import { describe, it, expect } from "vitest";
import { SCENE_METRICS } from "./scene";

/**
 * 用户反馈回归：桌子太大、人物/电脑太小。
 * 这里锁住比例，避免以后改场景时又把人物画小。
 */
describe("场景比例（用户反馈：桌子别太大、人物电脑别太小）", () => {
  it("桌子已收窄到 3.4u 以内（原 4.2u）", () => {
    expect(SCENE_METRICS.deskWidthU).toBeLessThanOrEqual(3.4);
  });

  it("人物明显放大：至少桌子宽度的 40%（原 1/4.2 ≈ 24%）", () => {
    expect(SCENE_METRICS.workerSizeU / SCENE_METRICS.deskWidthU).toBeGreaterThanOrEqual(0.4);
  });

  it("人物比显示器大（头要露出来）", () => {
    expect(SCENE_METRICS.workerSizeU).toBeGreaterThan(SCENE_METRICS.pcSizeU);
  });

  it("显示器也放大了：≥1.2u（原 1u）", () => {
    expect(SCENE_METRICS.pcSizeU).toBeGreaterThanOrEqual(1.2);
  });

  it("显示器偏移在桌宽范围内（不会飘出桌外）", () => {
    const halfDesk = SCENE_METRICS.deskWidthU / 2;
    const pcHalf = SCENE_METRICS.pcSizeU / 2;
    expect(SCENE_METRICS.pcOffsetU + pcHalf).toBeLessThan(halfDesk);
  });
});
