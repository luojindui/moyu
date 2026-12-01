// 试玩评审用 CDP 工具库（v1.0.5 复审）
// 铁律：
//  1) 所有"操作"一律走真实输入事件 Input.dispatchMouseEvent / Input.dispatchTouchEvent，禁止 DOM click()。
//  2) 每张场景截图前断言 6 个模态（#cards/#team/#journal/#arcade/#welcome/#boss-choice）全部 hidden，
//     不干净就用真实点击关掉再重拍；面板截图单独用 shotPanel()（只允许目标面板可见）。
//  3) 纯读取（状态/几何/测量）才允许 Runtime.evaluate。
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
  for (let i = 0; i < 300; i++) {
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

export async function evSafe(c, expr) {
  try {
    return await ev(c, expr);
  } catch (e) {
    return { __err: String(e).slice(0, 300) };
  }
}

export async function waitFor(c, expr, { timeoutMs = 15000, label = expr, poll = 60 } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    let r;
    try {
      r = await c.ev(expr);
    } catch {
      r = false;
    }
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

/** 鼠标移动（真实事件） */
export async function mouseMove(c, x, y) {
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0, pointerType: "mouse" });
}

/** 真实按下+抬起（走 Input.dispatchMouseEvent，非 DOM click） */
export async function clickAt(c, x, y, label = "click", { settle = 0 } = {}) {
  const t0 = Date.now();
  await mouseMove(c, x, y);
  const tMove = Date.now();
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" });
  const tDown = Date.now();
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" });
  const tUp = Date.now();
  const rec = noteInput("click", x, y, label, { dispatchMs: tUp - t0, downMs: tDown - tMove, upMs: tUp - tDown });
  if (settle) await sleep(settle);
  return rec;
}

/** 触屏点按（真实 Input.dispatchTouchEvent，用于移动端验证） */
export async function touchTapAt(c, x, y, label = "touchTap") {
  const t0 = Date.now();
  const pt = [{ x, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }];
  await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt, modifiers: 0 });
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], modifiers: 0 });
  const rec = noteInput("touchTap", x, y, label, { dispatchMs: Date.now() - t0 });
  return rec;
}

/** 真实滚轮（用于面板内滚动） */
export async function wheelAt(c, x, y, deltaX = 0, deltaY = 0, label = "wheel") {
  await mouseMove(c, x, y);
  await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX, deltaY, button: "none", buttons: 0, pointerType: "mouse" });
  const rec = noteInput("wheel", x, y, label, { deltaX, deltaY });
  return rec;
}

/** 真实触摸滑动 */
export async function swipeAt(c, x1, y1, x2, y2, label = "swipe", steps = 8) {
  const mk = (x, y) => [{ x, y, radiusX: 8, radiusY: 8, force: 1, id: 1 }];
  await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: mk(x1, y1) });
  for (let i = 1; i <= steps; i++) {
    const x = x1 + ((x2 - x1) * i) / steps;
    const y = y1 + ((y2 - y1) * i) / steps;
    await c.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: mk(x, y) });
    await sleep(12);
  }
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  noteInput("swipe", x2, y2, label, { x1, y1, x2, y2 });
}

/** 元素几何（只读） */
export async function rectOf(c, selector) {
  return ev(
    c,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`,
  );
}

/** 命中测试（只读）：返回该坐标最上层元素信息，用于证明"点到了该点的东西" */
export async function hitTest(c, x, y) {
  return ev(
    c,
    `(() => { const el = document.elementFromPoint(${x}, ${y}); if (!el) return null;
      const b = el.getBoundingClientRect();
      return { tag: el.tagName, id: el.id || "", cls: String(el.className || "").slice(0, 60),
        rect: { x: b.x, y: b.y, w: b.width, h: b.height },
        disabled: !!el.disabled, role: el.getAttribute && el.getAttribute("role") || "" }; })()`,
  );
}

/**
 * 真实点击一个元素中心（先做可见性 & 命中校验，命中不符也照点但会记录下来）。
 * 返回 {rect, hit, ok}
 */
export async function clickSelector(c, selector, label, { settle = 0, requireHit = true } = {}) {
  const r = await rectOf(c, selector);
  if (!r || r.w < 1 || r.h < 1) throw new Error(`clickSelector: 元素不可见/不存在 ${selector}`);
  const vp = await ev(c, `({ w: innerWidth, h: innerHeight })`);
  if (r.x < 0 || r.y < 0 || r.cx > vp.w || r.cy > vp.h) throw new Error(`clickSelector: 元素超出视口 ${selector} ${JSON.stringify(r)} vp=${JSON.stringify(vp)}`);
  const hit = await hitTest(c, r.cx, r.cy);
  // 命中校验在点击之前做（点击后面板可能关闭/遮罩出现，会造成假阴性）
  const hitOk = await ev(c, `(() => { const a = document.querySelector(${JSON.stringify(selector)}); const h = document.elementFromPoint(${r.cx}, ${r.cy}); return !!a && !!h && (a === h || a.contains(h)); })()`);
  const rec = await clickAt(c, r.cx, r.cy, label, { settle });
  rec.selector = selector;
  rec.rect = r;
  rec.hit = hit;
  rec.ok = hitOk;
  if (requireHit && !hitOk) console.log(`  [warn] 命中不符 ${selector}: hit=${JSON.stringify(hit)}`);
  return rec;
}

/* ------------------------------------------------------------------ */
/* 模态检查 / 截图（硬性要求）                                         */
/* ------------------------------------------------------------------ */
const MODAL_STATE_JS = `(() => {
  const vis = (id) => { const el = document.getElementById(id); if (!el) return false;
    const cs = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    return !el.classList.contains("hidden") && cs.display !== "none" && cs.visibility !== "hidden" && b.height > 1; };
  const out = {};
  for (const id of ${JSON.stringify(MODALS)}) out[id] = vis(id);
  return out;
})()`;

export async function modalState(c) {
  return ev(c, MODAL_STATE_JS);
}

export async function toastState(c) {
  return ev(
    c,
    `(() => { const el = document.getElementById("dom-toast"); if (!el) return { exists: false };
      const cs = getComputedStyle(el); const b = el.getBoundingClientRect();
      return { exists: true, show: el.classList.contains("show") && cs.opacity !== "0" && b.height > 1,
        text: el.textContent, rect: { x: b.x, y: b.y, w: b.width, h: b.height } }; })()`,
  );
}

async function waitToastGone(c, timeoutMs = 2600) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const t = await toastState(c);
    if (!t.show) return true;
    await sleep(80);
  }
  return false;
}

/** 真实点击关闭所有模态；返回关闭动作 */
export async function clearModals(c, label = "", { closeBoss = true } = {}) {
  const actions = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    const st = await modalState(c);
    const open = MODALS.filter((id) => st[id]);
    if (open.length === 0) return { clean: true, actions, state: st };
    for (const id of open) {
      try {
        if (id === "cards") {
          await clickSelector(c, "#cards-skip", `关掉今日摸鱼卡(${label})`, { settle: 200 });
        } else if (id === "welcome") {
          await clickSelector(c, "#welcome-ok", `关掉欢迎面板(${label})`, { settle: 200 });
        } else if (id === "boss-choice") {
          if (!closeBoss) throw new Error("boss-choice 打开且不允许自动关");
          await clickSelector(c, "#boss-opts button", `关掉老板弹层(${label})`, { settle: 260 });
        } else {
          await clickSelector(c, `#${id}-close`, `关掉#${id}(${label})`, { settle: 200 });
        }
        actions.push(id);
      } catch (e) {
        actions.push(`${id}:FAIL`);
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

/**
 * 场景截图：截图前必须断言 6 个模态全部 hidden（否则真实点击关掉再重拍），
 * 并等 DOM toast 消失，避免顶部长条盖住场景。最多重拍 3 次，仍不干净就抛错作废。
 */
export async function shotClean(c, file, label, { waitToast = true } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const before = await clearModals(c, label);
    if (!before.clean) throw new Error(`截图作废 ${file}: 模态关不掉 ${JSON.stringify(before.state)}`);
    if (waitToast) {
      const gone = await waitToastGone(c);
      if (!gone) console.log(`  [warn] toast 一直在，截图 ${path_name(file)} 可能带 toast`);
    }
    await sleep(120);
    const st = await modalState(c);
    if (MODALS.some((id) => st[id])) {
      console.log(`  [retry] ${label}: 断言前又弹出 ${JSON.stringify(st)}`);
      continue;
    }
    const toast = await toastState(c);
    await screenshot(c, file);
    const after = await modalState(c);
    if (MODALS.some((id) => after[id])) {
      console.log(`  [retry] ${label}: 截图后模态弹出，重拍`);
      continue;
    }
    shots.push({ file: path_name(file), label, modals: st, toast: toast.show, attempt });
    return { file, modalState: st, toast: toast.show };
  }
  throw new Error(`截图作废 ${file}: 3 次仍未通过模态断言`);
}

/** 面板截图：只允许 openId 目标面板可见，其余 5 个必须 hidden */
export async function shotPanel(c, file, openId, label) {
  const st = await modalState(c);
  if (!st[openId]) throw new Error(`面板截图失败 ${file}: ${openId} 未打开 ${JSON.stringify(st)}`);
  const others = MODALS.filter((id) => id !== openId && st[id]);
  if (others.length) throw new Error(`面板截图失败 ${file}: 其他模态也开着 ${JSON.stringify(others)}`);
  await screenshot(c, file);
  const after = await modalState(c);
  if (!after[openId]) throw new Error(`面板截图失败 ${file}: 截图期间 ${openId} 关闭了`);
  shots.push({ file: path_name(file), label, panel: openId, modals: st, attempt: 1 });
  return { file, modalState: st };
}

function path_name(f) {
  return String(f).replace(/^.*\/play-review\//, "");
}

/* ------------------------------------------------------------------ */
/* 页面内埋点（只读观测：输入延迟 / 模态开关时间 / 老板窗口）          */
/* ------------------------------------------------------------------ */
export async function installHooks(c) {
  const script = `(() => {
  if (window.__PR__) return "already";
  window.__PR__ = { downs: [], hudMuts: [], modalLog: [], boss: {}, rafFrames: [] };
  const PR = window.__PR__;
  document.addEventListener("pointerdown", (e) => {
    PR.downs.push({ t: performance.now(), ts: e.timeStamp, x: e.clientX, y: e.clientY,
      target: (e.target && (e.target.id || (typeof e.target.className === "string" && e.target.className) || e.target.tagName)) + "" });
    if (PR.downs.length > 2000) PR.downs.shift();
  }, true);
  const hud = document.getElementById("hud-moyu");
  if (hud) {
    new MutationObserver(() => {
      const d = PR.downs[PR.downs.length - 1];
      PR.hudMuts.push({ t: performance.now(), dt: d ? performance.now() - d.t : null, text: hud.textContent });
      if (PR.hudMuts.length > 2000) PR.hudMuts.shift();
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
        PR.modalLog.push({ id, open: !hidden, t: performance.now() });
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

/** 读取输入延迟统计 */
export function latencyStats(pr, sinceT = 0) {
  const muts = (pr?.hudMuts ?? []).filter((m) => m.dt !== null && m.t >= sinceT);
  const downs = (pr?.downs ?? []).filter((d) => d.t >= sinceT);
  const vals = muts.map((m) => m.dt).sort((a, b) => a - b);
  const pick = (p) => (vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * p))] : null);
  return {
    downs: downs.length,
    hudMutations: muts.length,
    median: pick(0.5),
    p90: pick(0.9),
    max: vals.length ? vals[vals.length - 1] : null,
    samples: muts.slice(0, 30).map((m) => +m.dt.toFixed(1)),
  };
}

/* ------------------------------------------------------------------ */
/* 场景量测：Canvas 绘制调用记录（只读观测、不改代码）                 */
/* ------------------------------------------------------------------ */
export async function installRecorder(c) {
  const script = `(() => {
  if (window.__DC__) return "already";
  window.__DC__ = [];
  window.__REC__ = false;
  const P = CanvasRenderingContext2D.prototype;
  const fr = P.fillRect;
  P.fillRect = function (x, y, w, h) {
    if (window.__REC__) window.__DC__.push(["r", x, y, w, h, String(this.fillStyle), this.globalAlpha]);
    return fr.call(this, x, y, w, h);
  };
  const di = P.drawImage;
  P.drawImage = function (...a) {
    if (window.__REC__) {
      const img = a[0];
      const src = (img && (img.currentSrc || img.src)) ? String(img.currentSrc || img.src) : "?";
      const name = src.split("/").pop();
      const nums = a.slice(1).map((v) => (typeof v === "number" ? v : -1));
      window.__DC__.push(["i", ...nums, name, this.globalAlpha]);
    }
    return di.apply(this, a);
  };
  const ar = P.arc;
  P.arc = function (x, y, r, sa, ea, ccw) {
    if (window.__REC__) window.__DC__.push(["a", x, y, r, String(this.fillStyle), String(this.strokeStyle), this.globalAlpha]);
    return ar.call(this, x, y, r, sa, ea, ccw);
  };
  const ft = P.fillText;
  P.fillText = function (t, x, y) {
    if (window.__REC__) window.__DC__.push(["t", String(t), x, y, String(this.fillStyle), this.font, this.globalAlpha]);
    return ft.apply(this, arguments);
  };
  return "installed";
})()`;
  return ev(c, script);
}

/** 录一帧真实绘制调用（页面真实渲染循环里的帧，不是伪造） */
export async function recordFrame(c, { ms = 90 } = {}) {
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(ms);
  await ev(c, `(window.__REC__ = false, 1)`);
  const ops = await ev(c, `window.__DC__`);
  return splitFrame(ops);
}

function splitFrame(ops) {
  if (!Array.isArray(ops)) return { frames: [], frame: null };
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
  return { frames, frame: frames.length ? frames[frames.length - 1] : null };
}

/** 把一帧绘制调用换算成"几何事实"（单位 CSS px；u = 16 虚拟像素 × scale） */
export function analyzeFrame(frame, canvasRect) {
  if (!frame) return null;
  const R = frame.filter((o) => o[0] === "r");
  const I = frame.filter((o) => o[0] === "i");
  const A = frame.filter((o) => o[0] === "a");
  const T = frame.filter((o) => o[0] === "t");
  const wall = R.find((o) => o[1] === 0 && o[2] === 0 && o[5] === "#454c6e");
  const floor = R.find((o) => o[5] === "#6a584a" && o[1] === 0 && o[6] === 1);
  if (!wall || !floor) return { error: "找不到墙面/地板基准矩形", wall, floor };
  const canvasX = canvasRect ? canvasRect.x : 0;
  const canvasY = canvasRect ? canvasRect.y : 0;
  const groundY = floor[2]; // CSS px(画布内)
  const groundPage = groundY + canvasY;
  const wallH = wall[4];
  // 用桌子宽度反推 scale（桌宽 3.4u = 54.4 × scale）
  const deskSurface = R.find((o) => o[5] === "#8a6a4a");
  let scale = null;
  if (deskSurface) {
    let best = Infinity;
    for (let s = 2; s <= 6; s++) {
      const d = Math.abs(deskSurface[3] - 54.4 * s);
      if (d < best) (best = d), (scale = s);
    }
  }
  const u = scale ? 16 * scale : null;
  // 矩形在页面坐标中的位置（截图用）
  const abs = (r) => ({ x: canvasX + r[1] / (canvasRect?.dsf ?? 1), y: canvasY + r[2] / (canvasRect?.dsf ?? 1), w: r[3] / (canvasRect?.dsf ?? 1), h: r[4] / (canvasRect?.dsf ?? 1) });
  // 注意：request 中绘制参数是 CSS 像素（ctx 已 setTransform(dpr)），所以不除 dsf
  const ab = (r) => ({ x: canvasX + r[1], y: canvasY + r[2], w: r[3], h: r[4] });
  const pick = (pred) => { const o = R.find(pred); return o ? ab(o) : null; };
  const desk = pick((o) => o[5] === "#8a6a4a");
  const deskHighlight = pick((o) => o[5] === "#a5825c");
  const deskEdge = pick((o) => o[5] === "#4a3021" && o[4] < 0.2 * (u || 48));
  const fridge = pick((o) => o[5] === "#d8e3ea");
  const lamp = pick((o) => o[5] === "#ffd76e" && o[4] > 0.2 * (u || 48));
  const board = pick((o) => o[5] === "#b8a982");
  const aquarium = pick((o) => o[5] === "#3f6f8a");
  const catbed = pick((o) => o[5] === "#c47a4f");
  const plantPot = pick((o) => o[5] === "#a4643f" && u && Math.abs(o[3] - 0.75 * u) < 2.5) || pick((o) => o[5] === "#a4643f");
  const rug = pick((o) => o[5] === "#a97556");
  const projector = pick((o) => o[5] === "#6f7488");
  const windowGlass = pick((o) => o[5] === "#5fa9d6");
  const clock = (() => { const o = A.find((a) => a[4] === "#e8e2d0"); return o ? ab(["r", o[1] - o[3], o[2] - o[3], o[3] * 2, o[3] * 2]) : null; })();
  const workerOp = I.find((o) => String(o.at(-2)).startsWith("worker-"));
  const pcOp = I.find((o) => String(o.at(-2)) === "computer.png");
  const coolerOp = I.find((o) => String(o.at(-2)) === "watercooler.png");
  const sp = (o) => (o ? ab(["r", o[5], o[6], o[7], o[8]]) : null);
  const worker = sp(workerOp);
  const pc = sp(pcOp);
  const cooler = sp(coolerOp);
  const workerIdx = frame.indexOf(workerOp);
  const pcIdx = frame.indexOf(pcOp);
  const coolerIdx = frame.indexOf(coolerOp);
  const deskSurfaceIdx = frame.indexOf(R.find((o) => o[5] === "#8a6a4a"));
  // 阴影：地面附近的深色半透明矩形（接触阴影）
  const contactShadows = R.filter((o) => o[5] === "#262b42" && o[6] < 0.35 && Math.abs(o[2] + o[4] - groundY) < 0.25 * (u || 48));
  const overlap = (a, b) => {
    if (!a || !b) return null;
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return { w: +w.toFixed(1), h: +h.toFixed(1), area: +(Math.max(0, w) * Math.max(0, h)).toFixed(1), positive: w > 0.5 && h > 0.5 };
  };
  const inU = (css) => (u ? +(css / u).toFixed(3) : null);
  return {
    scale, u,
    groundY: +groundY.toFixed(1),
    groundYU: inU(groundY),
    canvasW: +(wall[3] / 1).toFixed(1),
    desk, deskHighlight, fridge, lamp, board, aquarium, catbed, plantPot, rug, projector, windowGlass, clock, worker, pc, cooler,
    drawOrder: { worker: workerIdx, desk: deskSurfaceIdx, pc: pcIdx, cooler: coolerIdx, workerBeforeDesk: workerIdx >= 0 && deskSurfaceIdx >= 0 && workerIdx < deskSurfaceIdx, pcAfterWorker: pcIdx > workerIdx },
    workerBottomBelowDeskBoard: worker && desk ? +((worker.y + worker.h) - (desk.y + desk.h)).toFixed(1) : null,
    workerBottomBelowDeskBoardU: worker && desk ? inU(worker.y + worker.h - (desk.y + desk.h)) : null,
    workerSeatOverlapVu: worker && desk ? inU(worker.y + worker.h - desk.y) : null,
    monitorOverlapWorker: overlap(pc, worker),
    monitorOverlapWorkerU: (() => { const o = overlap(pc, worker); return o ? { wU: inU(o.w), hU: inU(o.h) } : null; })(),
    coolerBottomAboveGround: cooler ? +(groundPage - (cooler.y + cooler.h)).toFixed(1) : null,
    coolerBottomAboveGroundU: cooler ? inU(groundPage - (cooler.y + cooler.h)) : null,
    fridgeBottomVsGroundU: fridge ? inU(fridge.y + fridge.h - groundPage) : null,
    catbedBottomVsGroundU: catbed ? inU(catbed.y + catbed.h - groundPage) : null,
    plantBottomVsGroundU: plantPot ? inU(plantPot.y + plantPot.h - groundPage) : null,
    aquariumOnWall: aquarium ? +((groundPage - (aquarium.y + aquarium.h)) / (u || 48)).toFixed(2) : null,
    boardOnWall: board ? +((groundPage - (board.y + board.h)) / (u || 48)).toFixed(2) : null,
    clockOnWall: clock ? +((groundPage - (clock.y + clock.h)) / (u || 48)).toFixed(2) : null,
    overlaps: {
      clockAquarium: overlap(clock, aquarium),
      boardAquarium: overlap(board, aquarium),
      boardClock: overlap(board, clock),
      aquariumWindow: overlap(aquarium, windowGlass),
      projectorWindow: overlap(projector, windowGlass),
      coolerFridge: overlap(cooler, fridge),
      chairWorker: overlap(worker, pc),
      lampDesk: overlap(lamp, desk),
      catbedDeskLegs: null,
      plantFridge: overlap(plantPot, fridge),
      catbedCooler: overlap(catbed, cooler),
    },
    contactShadowCount: contactShadows.length,
    contactShadowSample: contactShadows.slice(0, 6).map((o) => ({ x: +o[1].toFixed(1), y: +o[2].toFixed(1), w: +o[3].toFixed(1), h: +o[4].toFixed(1), a: o[6] })),
    textOps: T.length,
    textSample: T.slice(0, 8).map((o) => ({ text: o[1], x: +o[2].toFixed(1), y: +o[3].toFixed(1), font: o[5], color: o[4] })),
  };
}

/* ------------------------------------------------------------------ */
/* 状态读取（只读）                                                    */
/* ------------------------------------------------------------------ */
export async function stateSnapshot(c) {
  return ev(
    c,
    `(() => { const s = window.__MOYU__?.state || {};
      return {
        moyu: s.moyu, totalEarned: s.totalEarned, totalClicks: s.totalClicks,
        levels: s.levels || {}, decor: s.decor || [], teamPoints: s.teamPoints, rank: s.rank,
        surviveStreak: s.surviveStreak, patrolSurvives: s.patrolSurvives, cards: s.cards,
        prestige: s.prestige,
      }; })()`,
  );
}

export async function uiMeasure(c) {
  return ev(
    c,
    `(() => {
  const r = (sel) => { const el = document.querySelector(sel); if (!el) return null;
    const b = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1),
      radius: cs.borderRadius, fontSize: cs.fontSize, display: cs.display, overflow: cs.overflow,
      scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight }; };
  const hitAt = (x, y) => { const el = document.elementFromPoint(x, y); return el ? { tag: el.tagName, id: el.id || "", cls: String(el.className || "").slice(0, 50) } : null; };
  const fabs = [...document.querySelectorAll("#fabs .fab")].map((el) => {
    const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    const badgeEls = [...el.querySelectorAll(".energy-badge,.talent-badge,.arcade-badge")];
    const bx = b.x + b.width / 2, by = b.y + b.height / 2;
    return { id: el.id, text: el.textContent.trim().slice(0, 6),
      x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1),
      radius: cs.borderRadius, fontSize: cs.fontSize,
      hit: hitAt(bx, by),
      badges: badgeEls.map((badge) => {
        const bb = badge.getBoundingClientRect();
        return { cls: badge.className, text: badge.textContent.trim(),
          x:+bb.x.toFixed(1), y:+bb.y.toFixed(1), w:+bb.width.toFixed(1), h:+bb.height.toFixed(1),
          inside: bb.x >= b.x - 0.5 && bb.y >= b.y - 0.5 && bb.right <= b.right + 0.5 && bb.bottom <= b.bottom + 0.5 };
      }) };
  });
  const shopCards = [...document.querySelectorAll("#shop-cards .shop-card")].map((el) => {
    const b = el.getBoundingClientRect();
    return { id: el.dataset.upgrade, x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1),
      affordable: el.classList.contains("affordable"), disabled: !!el.disabled,
      level: (el.querySelector(".shop-level")||{}).textContent || "",
      cost: (el.querySelector(".shop-cost b")||{}).textContent || "" };
  });
  const hud = r("#hud"), shop = r("#shop"), canvas = r("#stage"), app = r("#app");
  const hudSub = r(".hud-sub");
  const hudRank = r("#hud-rank"), hudCombo = r("#hud-combo");
  const hudSubOverflow = hudSub ? hudSub.scrollW > hudSub.clientW + 1 : null;
  const rankClipped = (() => { const el = document.querySelector("#hud-rank"); if (!el) return null; return el.scrollWidth > el.clientWidth + 1; })();
  return {
    vp: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, scrollW: document.documentElement.scrollWidth },
    app, hud, shop, canvas,
    canvasScaleGuess: (() => { const c = document.getElementById("stage"); const b = c.getBoundingClientRect();
      const byW = Math.round(b.width / 130), byH = Math.floor(b.height / 124);
      return { byWidth: byW, byHeight: byH, scale: Math.max(2, Math.min(6, Math.min(byW, byH))) }; })(),
    hudSub, hudSubOverflow, hudRank, rankClipped, hudCombo,
    fabBox: r("#fabs"),
    fabs, shopCards,
    shopHint: r("#shop-hint"),
    toasts: (() => { const el = document.getElementById("dom-toast"); if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { y:+b.y.toFixed(1), h:+b.height.toFixed(1), show: el.classList.contains("show") && cs.opacity !== "0" }; })(),
    modalRects: (() => { const out = {}; for (const id of ${JSON.stringify(MODALS)}) { const el = document.getElementById(id); if (el) { const b = el.getBoundingClientRect(); out[id] = { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; } } return out; })(),
    cardHeightSet: [...new Set(shopCards.map((c) => Math.round(c.h)))],
  };
})()`,
  );
}

/* ------------------------------------------------------------------ */
/* 面板开关时间测量（页面真实 class 变化时刻）                          */
/* ------------------------------------------------------------------ */
export async function panelTiming(c, triggerFn, openSel, label) {
  const t0 = await ev(c, `performance.now()`);
  await triggerFn();
  await waitFor(c, `(() => { const el = document.querySelector(${JSON.stringify(openSel)}); if (!el) return false; const b = el.getBoundingClientRect(); return b.height > 5 && !el.classList.contains("hidden"); })()`, { timeoutMs: 4000, label: `open ${openSel}`, poll: 8 });
  const t1 = await ev(c, `performance.now()`);
  const log = await ev(c, `window.__PR__?.modalLog ?? []`);
  return { label, openMs: +(t1 - t0).toFixed(1), modalLog: log.slice(-4) };
}

export function mkdirp(fs, dir) {
  fs.mkdirSync(dir, { recursive: true });
}