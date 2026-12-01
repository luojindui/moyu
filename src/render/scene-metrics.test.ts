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

  it("人物坐姿：底边必须落在桌板厚度之内（0 < overlap < 桌板厚度）", () => {
    // 小于桌板厚度 → 整个人藏在桌后；大于它 → 脚会从桌板下面露出来（上轮就是这样翻车的）
    expect(SCENE_METRICS.workerSeatOverlapU).toBeGreaterThan(0.08);
    expect(SCENE_METRICS.workerSeatOverlapU).toBeLessThan(SCENE_METRICS.deskTopThicknessU);
  });

  it("桌板不能太厚（原 0.5u 像 20cm 厚木板，评审建议 ≈0.25u）", () => {
    expect(SCENE_METRICS.deskTopThicknessU).toBeLessThanOrEqual(0.3);
  });

  it("饮水机不再过大/过小：1.6～2.0u 之间（评审建议 1.8u）", () => {
    expect(SCENE_METRICS.coolerSizeU).toBeGreaterThanOrEqual(1.6);
    expect(SCENE_METRICS.coolerSizeU).toBeLessThanOrEqual(2.0);
  });

  it("饮水机高度应接近冰箱（2.05u）的 70% 以上，不能只有一半", () => {
    expect(SCENE_METRICS.coolerSizeU / 2.05).toBeGreaterThanOrEqual(0.7);
  });

  it("显示器不挡人物脸：偏移至少 0.7u", () => {
    expect(SCENE_METRICS.pcOffsetU).toBeGreaterThanOrEqual(0.7);
  });

  it("显示器偏移在桌宽范围内（不会飘出桌外）", () => {
    const halfDesk = SCENE_METRICS.deskWidthU / 2;
    const pcHalf = SCENE_METRICS.pcSizeU / 2;
    expect(SCENE_METRICS.pcOffsetU + pcHalf).toBeLessThan(halfDesk);
  });
});
