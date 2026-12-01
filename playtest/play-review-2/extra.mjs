// v1.0.6 第二轮复审：在 play-review/lib.mjs 基础上补充的观测工具
// 铁律不变：所有"操作"一律真实鼠标事件；这里只做只读观测与截图。
import { writeFileSync } from "node:fs";
import { sleep } from "../lib/chrome.mjs";
import { ev, mouseMove, wheelAt, clickAt } from "./lib.mjs";

export const DEV = "http://127.0.0.1:5173/";
export const ONLINE = "https://luojindui.github.io/moyu/";

/* ---------------- 启动 / 资源就绪 ---------------- */
export async function waitBoot(c, timeoutMs = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const r = await ev(c, `(() => {
      const m = window.__MOYU__;
      if (!m || !document.getElementById("stage-wrap")) return false;
      const a = m.assets;
      const vals = a ? Object.values(a) : [];
      const loaded = vals.filter((v) => v === "loaded").length;
      const frames = typeof m.frames === "number" ? m.frames : 0;
      return loaded >= 3 && frames > 3;
    })()`);
    if (r === true) return true;
    await sleep(100);
  }
  throw new Error("waitBoot timeout");
}

export async function installExtras(c) {
  await ev(c, `(() => {
    if (window.__RAFLOG__) return "already";
    window.__RAFLOG__ = [];
    const loop = (t) => {
      window.__RAFLOG__.push(t);
      if (window.__RAFLOG__.length > 5000) window.__RAFLOG__.shift();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return "ok";
  })()`);
}

/* ---------------- 绘制调用记录（只读） ---------------- */
export async function recordCompleteFrame(c, { ms = 120 } = {}) {
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(ms);
  await ev(c, `(window.__REC__ = false, 1)`);
  const ops = await ev(c, `window.__DC__`);
  const { frames } = splitFrames(ops);
  // 除最后一帧（可能被截断）外，取最近的一个完整帧
  const complete = frames.length >= 2 ? frames[frames.length - 2] : frames[0] ?? null;
  return { frameCount: frames.length, frame: complete };
}

function splitFrames(ops) {
  if (!Array.isArray(ops)) return { frames: [] };
  const starts = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o[0] === "r" && o[1] === 0 && o[2] === 0 && o[5] === "#454c6e") starts.push(i);
  }
  const frames = [];
  for (let k = 0; k < starts.length; k++) {
    const a = starts[k];
    const b = k + 1 < starts.length ? starts[k + 1] : ops.length;
    frames.push(ops.slice(a, b));
  }
  return { frames };
}

/** 把一帧绘制调用转成原始几何（CSS px，画布内坐标） */
export function rawGeometry(frame) {
  if (!frame) return null;
  const rects = [];
  const images = [];
  const arcs = [];
  const texts = [];
  for (const o of frame) {
    if (o[0] === "r") rects.push({ color: o[5], x: +o[1].toFixed(2), y: +o[2].toFixed(2), w: +o[3].toFixed(2), h: +o[4].toFixed(2), a: o[6] });
    else if (o[0] === "i") images.push({ name: String(o[9]), x: +o[5].toFixed(2), y: +o[6].toFixed(2), w: +o[7].toFixed(2), h: +o[8].toFixed(2) });
    else if (o[0] === "a") arcs.push({ x: +o[1].toFixed(2), y: +o[2].toFixed(2), r: +o[3].toFixed(2), fill: String(o[4]), stroke: String(o[5]) });
    else if (o[0] === "t") texts.push({ text: String(o[1]), x: +o[2].toFixed(2), y: +o[3].toFixed(2), color: String(o[4]), font: String(o[5]) });
  }
  const wall = rects.find((r) => r.color === "#454c6e" && r.x === 0 && r.y === 0);
  const floor = rects.find((r) => r.color === "#6a584a" && r.x === 0 && r.a === 1);
  const deskTop = rects.find((r) => r.color === "#8a6a4a");
  const deskOutline = rects.find((r) => r.color === "#262b42" && deskTop && Math.abs(r.w - (deskTop.w + 0.12 * 16)) < 3);
  const deskEdge = rects.find((r) => r.color === "#4a3021" && deskTop && Math.abs(r.w - deskTop.w) < 3 && r.h < 6);
  return {
    canvasW: wall ? wall.w : null,
    canvasH: wall ? wall.h + (floor ? floor.h : 0) : null,
    wallH: wall ? wall.h : null,
    groundY: floor ? floor.y : null,
    floorH: floor ? floor.h : null,
    deskTop,
    deskOutline,
    deskEdge,
    rects,
    images,
    arcs,
    texts,
    worker: images.find((i) => i.name.startsWith("worker-")) ?? null,
    pc: images.find((i) => i.name === "computer.png") ?? null,
    cooler: images.find((i) => i.name === "watercooler.png") ?? null,
  };
}

export const overlap = (a, b) => {
  if (!a || !b) return { w: 0, h: 0, area: 0, positive: false };
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return { w: +w.toFixed(1), h: +h.toFixed(1), area: +(Math.max(0, w) * Math.max(0, h)).toFixed(1), positive: w > 0.6 && h > 0.6 };
};

/** 依颜色取矩形（scene.ts 的绘制色） */
export function rectsOfColor(rects, color) {
  return rects.filter((r) => r.color === color);
}
export function firstOfColor(rects, color, minW = 0, minH = 0) {
  return rects.find((r) => r.color === color && r.w >= minW && r.h >= minH) ?? null;
}

/* ---------------- 性能/时序读数 ---------------- */
export async function readPerf(c) {
  return ev(c, `(() => ({
    downs: (window.__PR__?.downs ?? []).slice(-600),
    hudMuts: (window.__PR__?.hudMuts ?? []).slice(-600),
    modalLog: (window.__PR__?.modalLog ?? []).slice(-200),
    raf: (window.__RAFLOG__ ?? []).slice(-3000),
  }))()`);
}

/** 从 pointerdown 到下一帧 rAF 的延迟 */
export function frameLatency(perf, since = 0) {
  const downs = (perf.downs ?? []).filter((d) => d.t >= since);
  const rafs = perf.raf ?? [];
  const out = [];
  for (const d of downs) {
    const nf = rafs.find((t) => t >= d.t);
    if (nf !== undefined) out.push(nf - d.t);
  }
  out.sort((a, b) => a - b);
  const pick = (p) => (out.length ? +out[Math.min(out.length - 1, Math.floor(out.length * p))].toFixed(2) : null);
  return { n: out.length, median: pick(0.5), p90: pick(0.9), max: pick(1), samples: out.slice(0, 20).map((v) => +v.toFixed(1)) };
}

/** HUD 大数字文本更新滞后（pointerdown → #hud-moyu 文本变化） */
export function hudLatency(perf, since = 0) {
  const vals = (perf.hudMuts ?? []).filter((m) => m.dt !== null && m.dt >= 0 && m.t >= since).map((m) => m.dt);
  vals.sort((a, b) => a - b);
  const pick = (p) => (vals.length ? +vals[Math.min(vals.length - 1, Math.floor(vals.length * p))].toFixed(1) : null);
  return { n: vals.length, median: pick(0.5), p90: pick(0.9), max: pick(1) };
}

/** 页面侧 perf 时钟读数 */
export async function perfNow(c) {
  return ev(c, `performance.now()`);
}

/**
 * 真实点击并测量"页面侧"耗时：clickAt 的 down 时间戳（页面 performancenow）
 * 返回 { clickedAt, downIdx }
 */
export async function clickTimed(c, x, y, label, opts = {}) {
  const before = await ev(c, `(window.__PR__?.downs?.length ?? 0)`);
  const rec = await clickAt(c, x, y, label, opts);
  const after = await ev(c, `(() => { const d = window.__PR__?.downs ?? []; return d.length > ${before} ? d[d.length-1].t : null; })()`);
  return { rec, downAt: after };
}

export async function clickSelectorTimed(c, selector, label, opts = {}) {
  const r = await rectOf(c, selector);
  if (!r || r.w < 1 || r.h < 1) throw new Error(`clickSelectorTimed: 不可见 ${selector}`);
  const [x, y] = [r.cx, r.cy];
  const downAt = await ev(c, `(window.__PR__?.downs?.length ?? 0)`);
  const rec = await clickAt(c, x, y, label, opts);
  const hit = await ev(c, `(() => { const d = window.__PR__?.downs ?? []; return d.length > ${downAt} ? d[d.length-1].t : null; })()`);
  const hitOk = await ev(c, `(() => { const a = document.querySelector(${JSON.stringify(selector)}); const h = document.elementFromPoint(${x}, ${y}); return !!a && !!h && (a === h || a.contains(h)); })()`);
  return { rec, downAt: hit, hitOk, rect: r };
}

export async function rectOf(c, selector) {
  return ev(c, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`);
}

/* ---------------- 滚动（真实滚轮） ---------------- */
/**
 * 用真实滚轮把 selector 滚进 containerSel 的可视区内。
 * 返回 { scrolled:次数, fallback:是否用了 scrollIntoView }
 */
export async function wheelIntoView(c, selector, containerSel, { maxSteps = 10, step = 220, label = "" } = {}) {
  let fallback = false;
  for (let i = 0; i < maxSteps; i++) {
    const v = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const box = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !box) return null;
      const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
      return { ok: a.top >= b.top + 8 && a.bottom <= b.bottom - 8 && a.top >= 0 && a.bottom <= innerHeight,
               a: { top: a.top, bottom: a.bottom }, b: { top: b.top, bottom: b.bottom }, sh: box.scrollHeight, st: box.scrollTop };
    })()`);
    if (!v) return { scrolled: i, fallback, missing: true };
    if (v.ok) return { scrolled: i, fallback };
    const r = await rectOf(c, containerSel);
    const dir = v.a.top < v.b.top ? -1 : 1;
    await wheelAt(c, r.cx, r.cy, 0, dir * step, `滚轮${label}`);
    await sleep(90);
  }
  // 兜底：DOM 滚动（不是"点击"操作，仅定位；实际购买仍是真实点击）
  await ev(c, `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: "center" })`);
  await sleep(120);
  fallback = true;
  return { scrolled: maxSteps, fallback };
}

/* ---------------- 截图 ---------------- */
/** 只抓 canvas 像素（纯场景、无 DOM 遮挡；用于像素量测） */
export async function canvasShot(c, file) {
  const dataUrl = await ev(c, `document.getElementById("stage").toDataURL("image/png")`);
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png")) throw new Error("canvasShot 失败: " + String(dataUrl).slice(0, 120));
  writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
  const dim = await ev(c, `(() => { const cv = document.getElementById("stage"); return { w: cv.width, h: cv.height, cssW: cv.getBoundingClientRect().width, cssH: cv.getBoundingClientRect().height, dpr: devicePixelRatio }; })()`);
  return { file, ...dim };
}

/* ---------------- 状态 ---------------- */
export async function stateFull(c) {
  return ev(c, `(() => { const s = window.__MOYU__?.state; if (!s) return null;
    return { moyu: s.moyu, totalEarned: s.totalEarned, totalClicks: s.totalClicks, levels: s.levels, decor: s.decor,
      energy: s.energy, talentsPoints: s.talents?.points, talentsUnlocked: s.talents?.unlocked, rank: s.rank, prestige: s.prestige,
      colleagues: Object.keys(s.team?.colleagues ?? {}), cards: s.cards ? { chosenDate: s.cards.chosenDate, skippedDate: s.cards.skippedDate, offers: s.cards.offers } : null,
      arcadePlayed: s.arcade?.played, streak: s.daily?.streak, saveVersion: s.v }; })()`);
}

/* ---------------- DOM 量测 ---------------- */
export async function domMeasure(c) {
  return ev(c, `(() => {
  const rct = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), right: +b.right.toFixed(1), bottom: +b.bottom.toFixed(1) }; };
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const hitAt = (x, y) => { const el = document.elementFromPoint(x, y); return el ? { tag: el.tagName, id: el.id || "", cls: String(el.className || "").slice(0, 50) } : null; };
  const fabs = [...document.querySelectorAll("#fabs .fab")].map((el) => {
    const b = rct(el); const c = cs(el);
    const badges = [...el.querySelectorAll(".energy-badge,.talent-badge,.arcade-badge,.badge")].map((bd) => {
      const bb = rct(bd); const bcs = cs(bd);
      return { cls: String(bd.className), text: bd.textContent, rect: bb, fontSize: bcs.fontSize, lineHeight: bcs.lineHeight, color: bcs.color, bg: bcs.backgroundColor,
        overflowX: bd.scrollWidth > bd.clientWidth + 1, scrollW: bd.scrollWidth, clientW: bd.clientWidth };
    });
    return { id: el.id, rect: b, radius: c.borderRadius, fontSize: c.fontSize, text: el.textContent.trim().slice(0, 3), hit: hitAt(b.x + b.w / 2, b.y + b.h / 2), badges };
  });
  const badgePairs = [];
  for (let i = 0; i < fabs.length; i++) for (let j = i + 1; j < fabs.length; j++) {
    for (const b1 of fabs[i].badges) for (const b2 of fabs[j].badges) {
      const w = Math.min(b1.rect.right, b2.rect.right) - Math.max(b1.rect.x, b2.rect.x);
      const h = Math.min(b1.rect.bottom, b2.rect.bottom) - Math.max(b1.rect.y, b2.rect.y);
      badgePairs.push({ a: fabs[i].id + "." + b1.cls, b: fabs[j].id + "." + b2.cls, w: +w.toFixed(1), h: +h.toFixed(1), overlap: w > 0.5 && h > 0.5 });
    }
  }
  const btns = {};
  for (const sel of ["#btn-arcade", "#btn-team", "#btn-mute", "#btn-journal", "#cards-skip", "#welcome-ok", "#team-close", "#journal-close", "#arcade-close", "#boss-opts button", "#tab-colleagues", "#tab-decor"]) {
    const el = document.querySelector(sel); const b = rct(el); const c = cs(el);
    btns[sel] = b ? { ...b, radius: c.borderRadius, fontSize: c.fontSize } : null;
  }
  const shop = [...document.querySelectorAll("#shop-cards .shop-card")].map((el) => {
    const b = rct(el);
    return { id: el.dataset.upgrade, rect: b, disabled: !!el.disabled, level: (el.querySelector(".shop-level") || {}).textContent || "", cost: (el.querySelector(".shop-cost b") || {}).textContent || "" };
  });
  const canvas = document.getElementById("stage");
  return {
    vp: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
    app: rct(document.getElementById("app")),
    hud: rct(document.getElementById("hud")),
    shop: rct(document.getElementById("shop")),
    stage: rct(canvas),
    fabs: rct(document.getElementById("fabs")),
    fabList: fabs, badgePairs, btns, shopCards: shop,
    onboarding: document.body.classList.contains("onboarding"),
    hudText: { moyu: (document.getElementById("hud-moyu") || {}).textContent, rank: (document.getElementById("hud-rank") || {}).textContent, combo: rct(document.getElementById("hud-combo")), comboText: (document.getElementById("hud-combo") || {}).textContent },
  };
})()`);
}

/** 面板开关时间（页面 perf 时钟）：返回 openMs / closeMs */
export async function panelTransition(c, actionFn, openSel, { expectOpen = true, timeoutMs = 4000 } = {}) {
  const before = await ev(c, `(window.__PR__?.modalLog ?? []).length`);
  const clickInfo = await actionFn();
  const downAt = clickInfo?.downAt ?? (await ev(c, `(() => { const d = window.__PR__?.downs ?? []; return d.length ? d[d.length-1].t : null; })()`));
  // 等模态状态变化
  const t0 = Date.now();
  let entry = null;
  while (Date.now() - t0 < timeoutMs) {
    const log = await ev(c, `(window.__PR__?.modalLog ?? []).slice(${before})`);
    entry = log.find((e) => e.id === openSel.replace(/^#/, "") && e.open === expectOpen) ?? null;
    if (entry) break;
    await sleep(20);
  }
  return { downAt, entry, ms: entry && downAt !== null ? +(entry.t - downAt).toFixed(1) : null, clickInfo };
}

/** 某模态从 open 到 close 的窗口毫秒数（页面 perf 时钟） */
export async function modalWindow(c, modalId, { timeoutMs = 9000 } = {}) {
  const t0 = Date.now();
  let openEntry = null;
  while (Date.now() - t0 < timeoutMs) {
    const log = await ev(c, `(window.__PR__?.modalLog ?? [])`);
    const opens = log.filter((e) => e.id === modalId && e.open === true);
    if (opens.length) { openEntry = opens[opens.length - 1]; break; }
    await sleep(20);
  }
  if (!openEntry) return null;
  const t1 = Date.now();
  while (Date.now() - t1 < timeoutMs) {
    const log = await ev(c, `(window.__PR__?.modalLog ?? [])`);
    const closes = log.filter((e) => e.id === modalId && e.open === false && e.t > openEntry.t);
    if (closes.length) return { openAt: openEntry.t, closeAt: closes[0].t, windowMs: +(closes[0].t - openEntry.t).toFixed(1) };
    await sleep(20);
  }
  return null;
}

export async function floatTexts(c) {
  return ev(c, `window.__MOYU__?.fxTexts?.() ?? []`);
}

/** 等 toast 消失 */
export async function waitToastGone(c, timeoutMs = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const show = await ev(c, `(() => { const el = document.getElementById("dom-toast"); if (!el) return false; const b = el.getBoundingClientRect(); const c = getComputedStyle(el); return el.classList.contains("show") && c.opacity !== "0" && b.height > 1; })()`);
    if (!show) return true;
    await sleep(80);
  }
  return false;
}

/** 批量读取选择器几何/字体（只读） */
export async function uiRects(c, selectors) {
  return ev(c, `(() => {
    const out = {};
    for (const sel of ${JSON.stringify(selectors)}) {
      const el = document.querySelector(sel);
      if (!el) { out[sel] = null; continue; }
      const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      out[sel] = { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1),
        fontSize: cs.fontSize, lineHeight: cs.lineHeight, color: cs.color, bg: cs.backgroundColor,
        radius: cs.borderRadius, overflowX: el.scrollWidth > el.clientWidth + 1 };
    }
    return out;
  })()`);
}

export { mouseMove };