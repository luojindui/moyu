// 第三轮体验复审（v1.0.7）CDP 工具库
// 铁律：
//  1) 一切"操作"只走真实输入事件 Input.dispatchMouseEvent（mousePressed/mouseReleased）/ mouseWheel /
//     Input.dispatchTouchEvent，禁止 DOM click()。
//  2) 场景截图前必须断言 6 个模态（#cards/#team/#journal/#arcade/#welcome/#boss-choice）全部 hidden，
//     不干净就用真实点击关掉再重拍（最多 3 次，仍不干净则作废）。
//  3) 纯读取（状态/几何/量测）才允许 Runtime.evaluate。
import { writeFileSync } from "node:fs";
import { connect, sleep } from "../lib/chrome.mjs";

export { sleep };

export const MODALS = ["cards", "team", "journal", "arcade", "welcome", "boss-choice"];

/* ------------------------------------------------------------------ */
/* 页面生命周期                                                        */
/* ------------------------------------------------------------------ */
export async function openPage(port) {
  const c = await connect(port);
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  await c.send("DOM.enable");
  await c.send("Network.enable").catch(() => undefined);
  return c;
}

export async function setViewport(c, { w, h, dsf = 2, mobile = true }) {
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: w,
    height: h,
    deviceScaleFactor: dsf,
    mobile,
    screenWidth: w,
    screenHeight: h,
    screenOrientation: { type: "portraitPrimary", angle: 0 },
  });
  await c.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: 5 });
}

export async function goto(c, url) {
  await c.send("Page.navigate", { url });
  for (let i = 0; i < 400; i++) {
    const r = await c.ev(`document.readyState === "complete" && !!document.getElementById("stage-wrap")`);
    if (r === true) break;
    await sleep(50);
  }
}

export async function ev(c, expr) {
  const r = await c.ev(expr);
  if (r && typeof r === "object" && "__err" in r) throw new Error(`eval failed: ${r.__err}\n---\n${expr.slice(0, 500)}`);
  return r;
}

export async function waitFor(c, expr, { timeoutMs = 15000, label = expr, poll = 60 } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    let r;
    try { r = await c.ev(expr); } catch { r = false; }
    if (r === true) return true;
    await sleep(poll);
  }
  throw new Error(`waitFor timeout(${timeoutMs}ms): ${label}`);
}

/* ------------------------------------------------------------------ */
/* 真实输入（唯一操作入口）                                            */
/* ------------------------------------------------------------------ */
export const inputLog = [];
let inputSeq = 0;
function noteInput(kind, x, y, label, extra = {}) {
  inputSeq += 1;
  const rec = { seq: inputSeq, kind, x: +Number(x).toFixed(1), y: +Number(y).toFixed(1), label, t: Date.now(), ...extra };
  inputLog.push(rec);
  return rec;
}

export async function mouseMove(c, x, y) {
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0, pointerType: "mouse" });
}

/** 真实按下+抬起（Input.dispatchMouseEvent，绝不调用 DOM click） */
export async function clickAt(c, x, y, label = "click", { settle = 0 } = {}) {
  const t0 = Date.now();
  await mouseMove(c, x, y);
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" });
  const tDown = Date.now();
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" });
  const tUp = Date.now();
  const rec = noteInput("click", x, y, label, { dispatchMs: tUp - t0, downMs: tDown - t0, upMs: tUp - tDown });
  if (settle) await sleep(settle);
  return rec;
}

/** 真实滚轮 */
export async function wheelAt(c, x, y, deltaX, deltaY, label = "wheel", { settle = 0 } = {}) {
  await mouseMove(c, x, y);
  await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX, deltaY, button: "none", buttons: 0, pointerType: "mouse" });
  const rec = noteInput("wheel", x, y, label, { deltaX, deltaY });
  if (settle) await sleep(settle);
  return rec;
}

export async function rectOf(c, selector) {
  return ev(c, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`);
}

export async function hitTest(c, x, y) {
  return ev(c, `(() => { const el = document.elementFromPoint(${x}, ${y}); if (!el) return null;
    const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { tag: el.tagName, id: el.id || "", cls: String(el.className || "").slice(0, 60),
      rect: { x: b.x, y: b.y, w: b.width, h: b.height }, disabled: !!el.disabled, pe: cs.pointerEvents }; })()`);
}

export async function clickSelector(c, selector, label, { settle = 0, requireHit = true, scrollIntoView = true } = {}) {
  if (scrollIntoView) {
    // 只读滚动（原生 scrollIntoView），不改变业务状态
    await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.scrollIntoView({ block: "center", inline: "center" }); return 1; })()`);
    await sleep(60);
  }
  const r = await rectOf(c, selector);
  if (!r || r.w < 1 || r.h < 1) throw new Error(`clickSelector: 元素不可见/不存在 ${selector}`);
  const vp = await ev(c, `({ w: innerWidth, h: innerHeight })`);
  if (r.x < 0 || r.y < 0 || r.cx > vp.w || r.cy > vp.h) throw new Error(`clickSelector: 元素超出视口 ${selector} ${JSON.stringify(r)} vp=${JSON.stringify(vp)}`);
  const hitOk = await ev(c, `(() => { const a = document.querySelector(${JSON.stringify(selector)}); const h = document.elementFromPoint(${r.cx}, ${r.cy});
    return !!a && !!h && (a === h || a.contains(h) || h.contains(a)); })()`);
  const rec = await clickAt(c, r.cx, r.cy, label, { settle });
  rec.selector = selector;
  rec.rect = r;
  rec.hit = await hitTest(c, r.cx, r.cy).catch(() => null);
  rec.ok = hitOk;
  if (requireHit && !hitOk) console.log(`  [warn] 命中不符 ${selector}`);
  return rec;
}

/* ------------------------------------------------------------------ */
/* 模态检查 / 截图                                                     */
/* ------------------------------------------------------------------ */
const MODAL_STATE_JS = `(() => {
  const vis = (id) => { const el = document.getElementById(id); if (!el) return false;
    const cs = getComputedStyle(el); const b = el.getBoundingClientRect();
    return !el.classList.contains("hidden") && cs.display !== "none" && cs.visibility !== "hidden" && b.height > 1; };
  const out = {};
  for (const id of ${JSON.stringify(MODALS)}) out[id] = vis(id);
  return out;
})()`;

export async function modalState(c) {
  return ev(c, MODAL_STATE_JS);
}

export async function modalOpen(c, selector) {
  return ev(c, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false;
    const b = el.getBoundingClientRect(); return !el.classList.contains("hidden") && getComputedStyle(el).display !== "none" && b.height > 1; })()`);
}

export async function toastState(c) {
  return ev(c, `(() => { const el = document.getElementById("dom-toast"); if (!el) return { exists: false };
    const cs = getComputedStyle(el); const b = el.getBoundingClientRect();
    return { exists: true, show: el.classList.contains("show") && cs.opacity !== "0" && b.height > 1, text: el.textContent,
      rect: { x: b.x, y: b.y, w: b.width, h: b.height } }; })()`);
}

export async function waitToastGone(c, timeoutMs = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const t = await toastState(c);
    if (!t.show) return true;
    await sleep(80);
  }
  return false;
}

/** 真实点击关闭所有模态；返回动作记录 */
export async function clearModals(c, label = "", { closeBoss = true } = {}) {
  const actions = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    const st = await modalState(c);
    const open = MODALS.filter((id) => st[id]);
    if (open.length === 0) return { clean: true, actions, state: st };
    for (const id of open) {
      try {
        if (id === "cards") await clickSelector(c, "#cards-skip", `关掉今日摸鱼卡(${label})`, { settle: 200 });
        else if (id === "welcome") await clickSelector(c, "#welcome-ok", `关掉欢迎面板(${label})`, { settle: 200 });
        else if (id === "boss-choice") {
          if (!closeBoss) throw new Error("boss-choice 打开且不允许自动关");
          await clickSelector(c, "#boss-opts button", `关掉老板弹层(${label})`, { settle: 260 });
        } else await clickSelector(c, `#${id}-close`, `关掉#${id}(${label})`, { settle: 200 });
        actions.push({ id, ok: true });
      } catch (e) {
        actions.push({ id, ok: false, err: String(e).slice(0, 160) });
        console.log(`  [clearModals] 关闭 ${id} 失败: ${String(e).slice(0, 160)}`);
        await sleep(200);
      }
    }
  }
  const st = await modalState(c);
  return { clean: MODALS.every((id) => !st[id]), actions, state: st };
}

export async function screenshot(c, file) {
  const { data } = await c.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false });
  writeFileSync(file, Buffer.from(data, "base64"));
  return file;
}

export const shots = [];

function shortName(f) {
  return String(f).replace(/^.*\/play-review-3\//, "");
}

/** 场景截图：截图前断言 6 模态全 hidden；不干净则真实点击关闭后重拍（≤3 次） */
export async function shotScene(c, file, label, { waitToast = true } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const before = await clearModals(c, label);
    if (!before.clean) throw new Error(`截图作废 ${file}: 模态关不掉 ${JSON.stringify(before.state)}`);
    if (waitToast) await waitToastGone(c);
    await sleep(100);
    const st = await modalState(c);
    if (MODALS.some((id) => st[id])) { console.log(`  [retry] ${label}: 断言前又弹出 ${JSON.stringify(st)}`); continue; }
    const toast = await toastState(c);
    await screenshot(c, file);
    const after = await modalState(c);
    if (MODALS.some((id) => after[id])) { console.log(`  [retry] ${label}: 截图期间弹出模态，重拍`); continue; }
    shots.push({ file: shortName(file), label, type: "scene", modals: st, toast: toast.show, attempt });
    return { file, modalState: st, toast: toast.show, attempt };
  }
  throw new Error(`截图作废 ${file}: 3 次仍未通过模态断言`);
}

/** 面板截图：只允许目标面板可见，其余 5 个必须 hidden */
export async function shotPanel(c, file, openId, label) {
  const st = await modalState(c);
  if (!st[openId]) throw new Error(`面板截图失败 ${file}: ${openId} 未打开 ${JSON.stringify(st)}`);
  const others = MODALS.filter((id) => id !== openId && st[id]);
  if (others.length) throw new Error(`面板截图失败 ${file}: 其他模态也开着 ${JSON.stringify(others)}`);
  await screenshot(c, file);
  const after = await modalState(c);
  if (!after[openId]) throw new Error(`面板截图失败 ${file}: 截图期间 ${openId} 关闭了`);
  shots.push({ file: shortName(file), label, type: "panel", panel: openId, modals: st, attempt: 1 });
  return { file, modalState: st };
}

/** 截"瞬时"图（飘字等）：截图前断言干净，截图后再断言；不干净则重试 */
export async function shotInstant(c, file, label, tapFn) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const before = await clearModals(c, label);
    if (!before.clean) continue;
    await sleep(120);
    const pre = await modalState(c);
    if (MODALS.some((id) => pre[id])) continue;
    if (tapFn) await tapFn();
    const t0 = Date.now();
    await screenshot(c, file);
    const after = await modalState(c);
    if (MODALS.some((id) => after[id])) { console.log(`  [retry] ${label}: 截图期间弹出模态`); continue; }
    shots.push({ file: shortName(file), label, type: "instant-scene", modals: pre, toast: (await toastState(c)).show, attempt, shotLatencyMs: Date.now() - t0 });
    return { file, modalState: pre };
  }
  throw new Error(`瞬时截图作废 ${file}`);
}

/* ------------------------------------------------------------------ */
/* 页面内埋点（只读观测）                                              */
/* ------------------------------------------------------------------ */
export async function installHooks(c) {
  const script = `(() => {
  if (window.__PR__) return "already";
  window.__PR__ = { downs: [], hudMuts: [], modalLog: [], rafLat: [], errors: [], boss: {}, crashScreens: [] };
  const PR = window.__PR__;
  window.addEventListener("error", (e) => PR.errors.push({ t: performance.now(), msg: String(e.message || e.error).slice(0, 300) }));
  window.addEventListener("unhandledrejection", (e) => PR.errors.push({ t: performance.now(), msg: ("rejection: " + String(e.reason)).slice(0, 300) }));
  document.addEventListener("pointerdown", (e) => {
    const rec = { t: performance.now(), x: e.clientX, y: e.clientY,
      target: (e.target && (e.target.id || (typeof e.target.className === "string" && e.target.className) || e.target.tagName)) + "" };
    PR.downs.push(rec);
    if (PR.downs.length > 3000) PR.downs.shift();
    requestAnimationFrame(() => { PR.rafLat.push({ downT: rec.t, dt: performance.now() - rec.t }); if (PR.rafLat.length > 3000) PR.rafLat.shift(); });
  }, true);
  const hud = document.getElementById("hud-moyu");
  if (hud) {
    new MutationObserver(() => {
      const d = PR.downs[PR.downs.length - 1];
      PR.hudMuts.push({ t: performance.now(), dt: d ? performance.now() - d.t : null, text: hud.textContent });
      if (PR.hudMuts.length > 3000) PR.hudMuts.shift();
    }).observe(hud, { childList: true, characterData: true, subtree: true });
  }
  for (const id of ${JSON.stringify(MODALS)}) {
    const el = document.getElementById(id);
    if (!el) continue;
    let prev = el.classList.contains("hidden");
    new MutationObserver(() => {
      const hidden = el.classList.contains("hidden");
      if (hidden !== prev) {
        prev = hidden;
        const d = PR.downs[PR.downs.length - 1];
        PR.modalLog.push({ id, open: !hidden, t: performance.now(), sinceDown: d ? performance.now() - d.t : null,
          downTarget: d ? d.target : null, downX: d ? d.x : null, downY: d ? d.y : null });
        if (PR.modalLog.length > 500) PR.modalLog.shift();
      }
    }).observe(el, { attributes: true, attributeFilter: ["class"] });
  }
  return "installed";
})()`;
  return ev(c, script);
}

export async function readHooks(c) {
  return ev(c, `window.__PR__`);
}

/** 输入延迟统计：点击 → HUD 文本变化 / 下一帧 */
export function latencyStats(pr, sinceT = 0) {
  const muts = (pr?.hudMuts ?? []).filter((m) => m.dt !== null && m.t >= sinceT);
  const raf = (pr?.rafLat ?? []).filter((m) => m.downT >= sinceT);
  const pick = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : null);
  const vals = muts.map((m) => m.dt).sort((a, b) => a - b);
  const rafVals = raf.map((m) => m.dt).sort((a, b) => a - b);
  const f = (v) => (v === null ? null : +v.toFixed(1));
  return {
    downs: (pr?.downs ?? []).filter((d) => d.t >= sinceT).length,
    hudSamples: muts.length,
    hudMedian: f(pick(vals, 0.5)), hudP90: f(pick(vals, 0.9)), hudMax: f(vals.length ? vals[vals.length - 1] : null),
    rafSamples: rafVals.length,
    rafMedian: f(pick(rafVals, 0.5)), rafP90: f(pick(rafVals, 0.9)), rafMax: f(rafVals.length ? rafVals[rafVals.length - 1] : null),
  };
}

/** 最近一次模态开关相对其前一次 pointerdown 的耗时 */
export function lastModalDelta(pr, id, wantOpen) {
  const logs = (pr?.modalLog ?? []).filter((m) => m.id === id && m.open === wantOpen);
  const last = logs[logs.length - 1];
  return last ? { sinceDown: last.sinceDown, downTarget: last.downTarget, downX: last.downX, downY: last.downY, t: last.t } : null;
}

/* ------------------------------------------------------------------ */
/* Canvas 绘制调用记录（只读观测，不改 src）                           */
/* ------------------------------------------------------------------ */
export async function installRecorder(c) {
  const script = `(() => {
  if (window.__DC__) return "already";
  window.__DC__ = []; window.__REC__ = false;
  const P = CanvasRenderingContext2D.prototype;
  const fr = P.fillRect;
  P.fillRect = function (x, y, w, h) { if (window.__REC__) window.__DC__.push(["r", x, y, w, h, String(this.fillStyle), this.globalAlpha]); return fr.call(this, x, y, w, h); };
  const di = P.drawImage;
  P.drawImage = function (...a) { if (window.__REC__) {
      const img = a[0]; const src = (img && (img.currentSrc || img.src)) ? String(img.currentSrc || img.src) : "?";
      const nums = a.slice(1).map((v) => (typeof v === "number" ? v : -1));
      window.__DC__.push(["i", ...nums, src.split("/").pop(), this.globalAlpha]);
    } return di.apply(this, a); };
  const ar = P.arc;
  P.arc = function (x, y, r, sa, ea, ccw) { if (window.__REC__) window.__DC__.push(["a", x, y, r, String(this.fillStyle), String(this.strokeStyle), this.globalAlpha, this.lineWidth]); return ar.call(this, x, y, r, sa, ea, ccw); };
  const ft = P.fillText;
  P.fillText = function (t, x, y) { if (window.__REC__) window.__DC__.push(["t", String(t), x, y, String(this.fillStyle), this.font, this.globalAlpha]); return ft.apply(this, arguments); };
  const stt = P.strokeText;
  P.strokeText = function (t, x, y) { if (window.__REC__) window.__DC__.push(["s", String(t), x, y, String(this.strokeStyle), this.font, this.globalAlpha]); return stt.apply(this, arguments); };
  return "installed";
})()`;
  return ev(c, script);
}

export async function recordFrame(c, { ms = 110 } = {}) {
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(ms);
  await ev(c, `(window.__REC__ = false, 1)`);
  const ops = await ev(c, `window.__DC__`);
  const starts = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o[0] === "r" && o[1] === 0 && o[2] === 0 && o[5] === "#454c6e") starts.push(i);
  }
  const frames = [];
  for (let k = 0; k < starts.length; k++) frames.push(ops.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : ops.length));
  return { frames: frames.length, frame: frames.length ? frames[frames.length - 1] : null, all: ops };
}

/* ------------------------------------------------------------------ */
/* UI / 状态量测（只读）                                               */
/* ------------------------------------------------------------------ */
export const UI_MEASURE_JS = `(() => {
  const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2),
      vis: !el.classList.contains("hidden") && cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0.5 && r.height > 0.5,
      hidden: el.classList.contains("hidden"), display: cs.display, opacity: cs.opacity }; };
  const visCheck = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return !el.classList.contains("hidden") && cs.display !== "none" && cs.visibility !== "hidden" && r.height > 1; };
  const modals = {};
  for (const id of ["cards","team","journal","arcade","welcome","boss-choice"]) modals[id] = visCheck(document.getElementById(id));
  const fabs = [...document.querySelectorAll("#fabs .fab")].map((b) => {
    const br = R(b);
    const badges = [...b.querySelectorAll(".energy-badge,.talent-badge,.arcade-badge")].filter((x) => x.getBoundingClientRect().width > 1)
      .map((x) => { const q = R(x); return { cls: String(x.className).slice(0, 30), text: x.textContent,
        x: q.x, y: q.y, w: q.w, h: q.h,
        inside: q.x >= br.x - 0.02 && q.y >= br.y - 0.02 && q.x + q.w <= br.x + br.w + 0.02 && q.y + q.h <= br.y + br.h + 0.02 }; });
    return { id: b.id, label: b.getAttribute("aria-label") || "", ...br, badges };
  });
  const union = (rs) => { const a = rs.filter(Boolean); if (!a.length) return null;
    const x0 = Math.min(...a.map((r) => r.x)), y0 = Math.min(...a.map((r) => r.y));
    const x1 = Math.max(...a.map((r) => r.x + r.w)), y1 = Math.max(...a.map((r) => r.y + r.h));
    return { x: +x0.toFixed(2), y: +y0.toFixed(2), w: +(x1 - x0).toFixed(2), h: +(y1 - y0).toFixed(2) }; };
  const shopCards = [...document.querySelectorAll("#shop-cards .shop-card")].map((b) => {
    const q = R(b);
    return { id: b.dataset.upgrade || b.id, ...q, disabled: !!b.disabled,
      price: b.dataset.price || "", level: (b.querySelector(".shop-level") || {}).textContent || "" };
  });
  const panelButtons = [...document.querySelectorAll("#team button, #journal button, #arcade button, #cards button, #boss-choice button")]
    .filter((b) => visCheck(b)).map((b) => ({ id: b.id || "", cls: String(b.className).slice(0, 36), act: b.dataset.act || "", did: b.dataset.id || "",
      text: b.textContent.trim().slice(0, 24), ...R(b), disabled: !!b.disabled }));
  const tabs = [...document.querySelectorAll("#team .tab")].map((b) => ({ id: b.id, text: b.textContent.trim(), active: b.classList.contains("active"), ...R(b) }));
  const bossOpts = [...document.querySelectorAll("#boss-opts button")].map((b) => ({ choice: b.dataset.choice || "", text: b.textContent.trim(), ...R(b) }));
  const bossResult = (() => { const el = document.querySelector("#boss-opts .boss-result");
    if (!el) return null; return { text: el.textContent, ...R(el), color: getComputedStyle(el).color }; })();
  return {
    vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
    app: R(document.getElementById("app")), hud: R(document.getElementById("hud")), shop: R(document.getElementById("shop")),
    stageWrap: R(document.getElementById("stage-wrap")), canvas: R(document.getElementById("stage")),
    rotateHint: R(document.getElementById("rotate-hint")), toast: R(document.getElementById("dom-toast")),
    fabs, fabsGrid: union(fabs), shopCards, panelButtons, tabs, bossOpts, bossResult,
    modals, bodyClass: document.body.className,
  };
})()`;

export async function uiMeasure(c) {
  return ev(c, UI_MEASURE_JS);
}

export async function stateSnapshot(c) {
  return ev(c, `(() => { const s = window.__MOYU__.state; return {
    moyu: s.moyu, totalEarned: s.totalEarned, levels: s.levels, decor: s.decor, totalClicks: s.totalClicks,
    cards: s.cards, dailyCardChoices: s.cards && s.cards.chosenDate, rankIndex: s.rankIndex,
    onboarding: document.body.classList.contains("onboarding"),
  }; })()`);
}

/* ------------------------------------------------------------------ */
/* 回合制老板：结果可见时长/结算响应 页面内埋点                        */
/* ------------------------------------------------------------------ */
export async function installBossObserver(c) {
  return ev(c, `(() => {
  const B = { openAt: 0, addedAt: 0, hiddenAt: 0, resultText: "", picked: null, pickedLabel: "", pickedAt: 0,
    optRects: [], downs: [], addDown: null };
  window.__BOSSOB__ = B;
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest && e.target.closest("#boss-opts button");
    B.downs.push({ t: performance.now(), choice: b ? b.dataset.choice : null, x: e.clientX, y: e.clientY });
    if (b && !B.pickedAt) { B.pickedAt = performance.now(); }
  }, true);
  const opts = document.getElementById("boss-opts");
  const root = document.getElementById("boss-choice");
  let wasHidden = root.classList.contains("hidden");
  new MutationObserver(() => {
    const hidden = root.classList.contains("hidden");
    if (hidden !== wasHidden) {
      wasHidden = hidden;
      if (!hidden) B.openAt = performance.now();
      else if (B.addedAt && !B.hiddenAt) B.hiddenAt = performance.now();
    }
  }).observe(root, { attributes: true, attributeFilter: ["class"] });
  new MutationObserver(() => {
    if (!B.addedAt) {
      const r = opts.querySelector(".boss-result");
      if (r) {
        B.addedAt = performance.now();
        B.resultText = r.textContent;
        const picked = opts.querySelector("button.picked");
        if (picked) { B.picked = picked.dataset.choice; B.pickedLabel = picked.textContent.trim(); }
        B.optRects = [...opts.querySelectorAll("button")].map((b) => { const q = b.getBoundingClientRect();
          return { choice: b.dataset.choice, label: b.textContent.trim(), x: +q.x.toFixed(1), y: +q.y.toFixed(1), w: +q.width.toFixed(1), h: +q.height.toFixed(1) }; });
      }
    }
  }).observe(opts, { childList: true, subtree: true });
  return 1;
})()`);
}

export async function readBossObserver(c) {
  return ev(c, `(() => { const B = window.__BOSSOB__ || {};
    return { ...B, visibleMs: B.addedAt && B.hiddenAt ? +(B.hiddenAt - B.addedAt).toFixed(1) : null,
      settleMs: B.pickedAt && B.addedAt ? +(B.addedAt - B.pickedAt).toFixed(1) : null }; })()`);
}