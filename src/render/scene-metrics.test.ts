import { describe, it, expect } from "vitest";
import { SCENE_METRICS, snappedSpriteHeightU } from "./scene";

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

describe("底边锚定：精灵按整数吸附后的真实高度（P1/P2 回归）", () => {
  it("吸附高度是 16/scale 的整数倍，且与名义高度差 ≤ 半个源像素", () => {
    const sizes = [SCENE_METRICS.workerSizeU, SCENE_METRICS.coolerSizeU, SCENE_METRICS.pcSizeU];
    for (const sizeU of sizes) {
      for (let scale = 2; scale <= 6; scale++) {
        const drawnVirtual = snappedSpriteHeightU(sizeU, scale);
        const drawnCss = drawnVirtual * scale;
        expect(Math.abs(drawnCss - Math.round(drawnCss))).toBeLessThan(1e-6);
        expect(Math.round(drawnCss) % 16).toBe(0);
        // 整数吸附最多差半个源像素（16/scale 的一半）
        expect(Math.abs(drawnVirtual - sizeU * 16)).toBeLessThanOrEqual(8 / scale + 1e-9);
      }
    }
  });
});

describe("FAB 2×2 网格不与饮水机相交（P2 回归：地板 30% 后 FAB 列曾压饮水机）", () => {
  // 与 src/style.css 的 #fabs 同步：2 列 × 44px、gap 8px、right 10px、bottom = shop-h + 12px
  const FAB = { cols: 2, size: 44, gap: 8, right: 10, bottomGap: 12 } as const;

  // 三个验收视口（hud/shop 高度取自真实点击实测）
  const VIEWPORTS = [
    { name: "390×844", w: 390, h: 844, hudH: 75, shopH: 174.5 },
    { name: "375×667", w: 375, h: 667, hudH: 55.2, shopH: 158 },
    { name: "1280×800", w: 1280, h: 800, hudH: 75, shopH: 174.5 },
  ] as const;

  for (const vp of VIEWPORTS) {
    it(`${vp.name}：FAB 网格矩形 × 饮水机矩形 = 0`, () => {
      const canvasW = Math.min(vp.w, 900); // #app max-width 900
      const canvasH = vp.h - vp.hudH - vp.shopH;
      const scale = Math.max(
        2,
        Math.min(6, Math.min(Math.round(canvasW / 130), Math.floor(canvasH / 124))),
      );
      const u = 16;
      const vw = canvasW / scale;
      const vh = canvasH / scale;
      const groundY = vh - Math.min(4.2 * u, vh * 0.30);
      const canvasX = (vp.w - canvasW) / 2;
      const canvasY = vp.hudH;

      // 饮水机：右边贴 vw-0.35u，底边精确贴地（snapped height）
      const coolerCssSize = snappedSpriteHeightU(SCENE_METRICS.coolerSizeU, scale) * scale;
      const cooler = {
        x: canvasX + (vw - 2.15 * u) * scale,
        y: canvasY + groundY * scale - coolerCssSize,
        w: coolerCssSize,
        h: coolerCssSize,
      };

      // FAB 2×2 网格
      const gridW = FAB.cols * FAB.size + (FAB.cols - 1) * FAB.gap;
      const gridH = gridW; // 2 行
      const fabRight = Math.max(FAB.right, (vp.w - 900) / 2 + FAB.right);
      const fab = {
        x: vp.w - fabRight - gridW,
        y: vp.h - vp.shopH - FAB.bottomGap - gridH,
        w: gridW,
        h: gridH,
      };

      const overlapW = Math.min(cooler.x + cooler.w, fab.x + fab.w) - Math.max(cooler.x, fab.x);
      const overlapH = Math.min(cooler.y + cooler.h, fab.y + fab.h) - Math.max(cooler.y, fab.y);
      // 任一方向不相交 => 交集面积为 0
      expect(overlapW <= 0 || overlapH <= 0).toBe(true);
    });
  }
});
