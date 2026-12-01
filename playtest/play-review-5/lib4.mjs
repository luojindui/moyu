// 第四轮验收（v1.0.8）补充工具：布局探针 / rAF 布局采样器 / 真实滚轮滚到可见。
// 铁律同 lib.mjs：操作只走真实输入；这里只有"只读观测"（getBoundingClientRect / computed style / rAF 采样）。
import { ev, sleep, wheelAt } from "./lib.mjs";

/** 只读布局探针：HUD/商店/画布/任务条/卡片高度/FAB 网格 → 用于首购前后跳变量测 */
export async function layoutProbe(c) {
  return ev(c, `(() => {
    const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2),
        display: cs.display, position: cs.position, vis: b.width > 0.5 && b.height > 0.5 }; };
    const quest = document.getElementById("quest");
    const qcs = quest ? getComputedStyle(quest) : null;
    const canvas = document.getElementById("stage");
    const cvr = canvas ? canvas.getBoundingClientRect() : null;
    const qr = quest && !quest.classList.contains("hidden") ? quest.getBoundingClientRect() : null;
    let overlap = null;
    if (qr && cvr) {
      const w = Math.min(qr.right, cvr.right) - Math.max(qr.left, cvr.left);
      const h = Math.min(qr.bottom, cvr.bottom) - Math.max(qr.top, cvr.top);
      overlap = { x: +Math.max(qr.left, cvr.left).toFixed(2), y: +Math.max(qr.top, cvr.top).toFixed(2),
        w: +Math.max(0, w).toFixed(2), h: +Math.max(0, h).toFixed(2), area: +(Math.max(0, w) * Math.max(0, h)).toFixed(1) };
    }
    const levelEl = document.querySelector("#shop-cards .shop-card .shop-level");
    const lcs = levelEl ? getComputedStyle(levelEl) : null;
    return {
      vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
      hud: R(document.getElementById("hud")), shop: R(document.getElementById("shop")),
      canvas: R(canvas), fabs: R(document.getElementById("fabs")),
      stageWrap: R(document.getElementById("stage-wrap")), app: R(document.getElementById("app")),
      quest: { rect: R(quest), hidden: quest ? quest.classList.contains("hidden") : null,
        pointerEvents: qcs ? qcs.pointerEvents : null, zIndex: qcs ? qcs.zIndex : null, position: qcs ? qcs.position : null },
      questOverlapCanvas: overlap,
      shopLevelCss: lcs ? { position: lcs.position, display: lcs.display, minHeight: lcs.minHeight, height: R(levelEl).h } : null,
      cards: [...document.querySelectorAll("#shop-cards .shop-card")].map((el) => {
        const b = el.getBoundingClientRect();
        return { id: el.dataset.upgrade, h: +b.height.toFixed(2), lv: (el.querySelector(".shop-level") || {}).textContent || "",
          disabled: !!el.disabled, next: (el.querySelector(".shop-next") || {}).textContent || "",
          remain: (el.querySelector(".shop-remain") || {}).textContent || "" };
      }),
      shopHVar: getComputedStyle(document.documentElement).getPropertyValue("--shop-h").trim(),
      bodyClass: document.body.className,
      totalClicks: window.__MOYU__ ? window.__MOYU__.state.totalClicks : null,
      onboarding: document.body.classList.contains("onboarding"),
    };
  })()`);
}

/** 页面内 rAF 布局采样器（只读），用于抓首购瞬间的逐帧跳变 */
export async function installLayoutSampler(c) {
  return ev(c, `(() => {
    if (window.__LAY__) return "already";
    window.__LAY__ = { samples: [], on: false, max: 600 };
    const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect();
      return [+b.x.toFixed(2), +b.y.toFixed(2), +b.width.toFixed(2), +b.height.toFixed(2)]; };
    const hud = document.getElementById("hud"), shop = document.getElementById("shop"), stage = document.getElementById("stage");
    const fabs = document.getElementById("fabs"), quest = document.getElementById("quest");
    const loop = () => {
      const L = window.__LAY__;
      if (L.on) {
        L.samples.push({ t: +performance.now().toFixed(1),
          hud: R(hud), shop: R(shop), canvas: R(stage), fabs: R(fabs),
          quest: quest && !quest.classList.contains("hidden") ? R(quest) : null,
          cardHs: [...document.querySelectorAll("#shop-cards .shop-card")].map((el) => +el.getBoundingClientRect().height.toFixed(2)),
          hudText: (document.getElementById("hud-moyu") || {}).textContent || "",
          shopHVar: getComputedStyle(document.documentElement).getPropertyValue("--shop-h").trim() });
        if (L.samples.length >= L.max) L.on = false;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return "installed";
  })()`);
}

export async function startLayoutSampler(c) {
  return ev(c, `(window.__LAY__.samples = [], window.__LAY__.on = true, 1)`);
}
export async function stopLayoutSampler(c) {
  return ev(c, `(window.__LAY__.on = false, window.__LAY__.samples.length)`);
}
export async function readLayoutSampler(c) {
  return ev(c, `window.__LAY__.samples`);
}

/** 逐帧跳变分析：首帧与末帧的布局差 + 单帧最大突变 */
export function layoutJumpStats(samples) {
  if (!samples || samples.length < 2) return null;
  const s0 = samples[0], sN = samples[samples.length - 1];
  const keys = ["hud", "shop", "canvas", "fabs", "quest"];
  const net = {};
  for (const k of keys) {
    if (!s0[k] || !sN[k]) { net[k] = { before: s0[k], after: sN[k], delta: null }; continue; }
    net[k] = { before: s0[k], after: sN[k], delta: [ +(sN[k][1] - s0[k][1]).toFixed(2), +(sN[k][3] - s0[k][3]).toFixed(2) ] };
  }
  const jumps = { hudH: 0, shopH: 0, canvasY: 0, canvasH: 0, fabsY: 0, questH: 0, cardH: 0 };
  let worst = null;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const cand = [
      ["hudH", a.hud && b.hud ? b.hud[3] - a.hud[3] : null],
      ["shopH", a.shop && b.shop ? b.shop[3] - a.shop[3] : null],
      ["canvasY", a.canvas && b.canvas ? b.canvas[1] - a.canvas[1] : null],
      ["canvasH", a.canvas && b.canvas ? b.canvas[3] - a.canvas[3] : null],
      ["fabsY", a.fabs && b.fabs ? b.fabs[1] - a.fabs[1] : null],
      ["questH", a.quest && b.quest ? b.quest[3] - a.quest[3] : null],
      ["cardH", (a.cardHs && b.cardHs) ? Math.max(...b.cardHs.map((v, j) => Math.abs(v - (a.cardHs[j] ?? v)))) : null],
    ];
    for (const [k, d] of cand) {
      if (d === null || Math.abs(d) < 0.006) continue;
      jumps[k] += 1;
      if (!worst || Math.abs(d) > Math.abs(worst.delta)) worst = { key: k, delta: +d.toFixed(2), t: b.t, i };
    }
  }
  return { frames: samples.length, first: s0.t, last: sN.t, net, jumpFrames: jumps, worstFrameJump: worst,
    cardHeightsFirst: s0.cardHs, cardHeightsLast: sN.cardHs, hudTextFirst: s0.hudText, hudTextLast: sN.hudText };
}

/** 真实滚轮滚动容器直到目标元素完整可见（不用 scrollIntoView 代替真实滚动） */
export async function wheelUntilVisible(c, sel, containerSel, label) {
  for (let i = 0; i < 22; i++) {
    const box = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !cont) return null;
      const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      const fully = a.y >= b.y + 1 && a.y + a.height <= b.y + b.height - 1 && a.width > 1 && a.height > 1;
      return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, fully, elY: a.y, contBottom: b.y + b.height, elH: a.height }; })()`);
    if (!box) return -1;
    if (box.fully) return i;
    await wheelAt(c, box.cx, box.cy, 0, 240, `${label}-wheel${i + 1}`, { settle: 130 });
  }
  return -1;
}