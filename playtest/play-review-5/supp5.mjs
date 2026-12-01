// 第五轮补充验收（v1.0.9）：375×667 / 1280×800 —— 任务条浮层 5 击、首购前后布局、后续购买是否仍跳、
// 线上 v1.0.9 对照。全程真实输入；截图前断言 6 模态 hidden。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickAt, clickSelector, hitTest, modalState, clearModals, shotScene, shotPanel, wheelAt,
  installHooks, readHooks, installRecorder, recordFrame, shots, inputLog, stateSnapshot, uiMeasure,
} from "./lib.mjs";
import {
  layoutProbe, installLayoutSampler, startLayoutSampler, stopLayoutSampler,
  readLayoutSampler, layoutJumpStats, wheelUntilVisible,
} from "./lib4.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const ONLINE = "https://luojindui.github.io/moyu/";

const out = { startedAt: new Date().toISOString(), questBand375: {}, questBand1280: {}, jump375: {}, jump1280: {},
  extra375: { purchases: [] }, extra1280: { purchases: [] }, prod: {}, errors: [] };
const save = () => writeFileSync(`${DIR}supp.json`, JSON.stringify({ ...out, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);
const isOpenJs = (id) => `!document.getElementById("${id}").classList.contains("hidden")`;

const CHILD_JS = `(() => {
  const card = document.querySelector('#shop-cards .shop-card[data-upgrade="coffee"]');
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2),
      lh: cs.lineHeight, fs: cs.fontSize, pos: cs.position, disp: cs.display, minH: cs.minHeight }; };
  const cards = [...document.querySelectorAll('#shop-cards .shop-card')].map((el) => {
    const b = el.getBoundingClientRect(); const nx = el.querySelector('.shop-next');
    return { id: el.dataset.upgrade, h: +b.height.toFixed(2), nextText: nx.textContent, nextH: +nx.getBoundingClientRect().height.toFixed(2),
      nextMinH: getComputedStyle(nx).minHeight, nextLh: getComputedStyle(nx).lineHeight, nextFs: getComputedStyle(nx).fontSize,
      levelText: (el.querySelector('.shop-level') || {}).textContent || "", remainText: (el.querySelector('.shop-remain') || {}).textContent || "",
      valueText: (el.querySelector('.shop-value') || {}).textContent || "" };
  });
  return { card: R(card), cardH: card.getBoundingClientRect().height,
    children: [...card.children].map((el) => ({ cls: String(el.className), text: (el.textContent || '').slice(0, 44), ...R(el) })),
    shopH: document.getElementById('shop').getBoundingClientRect().height,
    canvasH: document.getElementById('stage').getBoundingClientRect().height,
    hudH: document.getElementById('hud').getBoundingClientRect().height,
    fabsY: document.getElementById('fabs').getBoundingClientRect().y, cards,
    shopNext: (() => { const el = card.querySelector('.shop-next'); const b = el.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(el).lineHeight || '16.25');
      return { text: el.textContent, h: +b.height.toFixed(2), lh, numLines: +(b.height / lh).toFixed(2), minH: getComputedStyle(el).minHeight }; })(),
  };
})()`;

async function boot(c) {
  await installHooks(c);
  await installRecorder(c);
  await installLayoutSampler(c);
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 20000, label: "__MOYU__" });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 25000, label: "sprites" });
  await sleep(400);
}

async function recordFrameRetry(c, tries = 12) {
  for (let i = 0; i < tries; i++) {
    const rec = await recordFrame(c, { ms: 120 });
    if (rec && rec.frame && rec.frame.length > 40) return rec;
    await sleep(90);
  }
  return { frames: 0, frame: [] };
}
async function captureClean(c) {
  for (let i = 0; i < 10; i++) {
    const rec = await recordFrameRetry(c);
    const texts = (rec.frame || []).filter((o) => o[0] === "t" || o[0] === "s").map((o) => o[1]);
    if (!texts.some((t) => /丢梗|戳它|老板|巡逻/.test(String(t)))) return rec;
    await sleep(900);
  }
  return await recordFrameRetry(c);
}

async function captureViewport(c, tag, shotFile) {
  const ui = await uiMeasure(c);
  const probe = await layoutProbe(c);
  const rec = await captureClean(c);
  const shot = await shotScene(c, `${DIR}${shotFile}`, tag);
  out.viewports = out.viewports || {};
  out.viewports[tag] = { ui, probe, frame: rec.frame, frames: rec.frames, shot };
  save();
  log(`  [${tag}] canvas=${JSON.stringify(ui.canvas && { h: ui.canvas.h, y: ui.canvas.y })} hud.h=${ui.hud && ui.hud.h} shop.h=${ui.shop && ui.shop.h}`);
  return { ui, probe, frame: rec.frame };
}

async function questBandProbe5(c, tag, shotFile) {
  const p = await layoutProbe(c);
  const rec = await recordFrameRetry(c);
  const res = { tag, quest: p.quest, canvas: p.canvas, overlap: p.questOverlapCanvas, pointerEvents: p.quest && p.quest.pointerEvents, frame: rec.frame };
  if (p.questOverlapCanvas && p.questOverlapCanvas.h > 1) {
    const ov = p.questOverlapCanvas;
    const taps = [];
    for (let i = 0; i < 5; i++) {
      const x = ov.x + ov.w * (0.1 + 0.2 * i);
      const y = ov.y + ov.h / 2;
      const before = (await stateSnapshot(c)).totalClicks;
      const hit = await hitTest(c, x, y);
      await clickAt(c, x, y, `任务条覆盖带点击#${i + 1}(${tag})`);
      await sleep(140);
      const after = (await stateSnapshot(c)).totalClicks;
      taps.push({ x: +x.toFixed(1), y: +y.toFixed(1), hit: hit && { tag: hit.tag, id: hit.id, cls: hit.cls, pe: hit.pe }, delta: after - before });
    }
    const outX = ov.x + ov.w / 2;
    const outY = Math.min(p.canvas.y + p.canvas.h - 8, ov.y + ov.h + 14);
    const beforeOut = (await stateSnapshot(c)).totalClicks;
    await clickAt(c, outX, outY, `任务条下方画布(${tag})`);
    await sleep(140);
    const afterOut = (await stateSnapshot(c)).totalClicks;
    res.inBand = { taps, totalDelta: taps.reduce((s, t) => s + t.delta, 0), hitCount: taps.filter((t) => t.delta === 1).length };
    res.belowBand = { x: +outX.toFixed(1), y: +outY.toFixed(1), delta: afterOut - beforeOut };
  }
  if (shotFile) res.shot = await shotScene(c, `${DIR}${shotFile}`, `任务条浮层(${tag})`);
  return res;
}

/** 真实滚轮横向滚动商店卡片，直到目标卡片完整可见（商店是横向 overflow-x 容器） */
async function wheelUntilVisibleX(c, sel, containerSel, label) {
  for (let i = 0; i < 26; i++) {
    const box = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !cont) return null;
      const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      const fully = a.x >= b.x + 1 && a.x + a.width <= b.x + b.width - 1 && a.width > 1 && a.height > 1;
      const dir = a.x < b.x ? -1 : 1;
      return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, fully, dir }; })()`);
    if (!box) return -1;
    if (box.fully) return i;
    await wheelAt(c, box.cx, box.cy, box.dir * 260, 0, `${label}-wheel${i + 1}`, { settle: 150 });
  }
  return -1;
}

async function tapCanvas(c, n, yFrac = 0.5) {
  const ui = await uiMeasure(c);
  const cv = ui.canvas;
  for (let i = 0; i < n; i++) {
    await clickAt(c, cv.x + cv.w * (0.35 + 0.1 * (i % 4)), cv.y + cv.h * yFrac, `戳#${i + 1}(${cv.w}x${cv.h})`);
    await sleep(105);
  }
}
async function closeCardsIfOpen(c, tag) {
  await sleep(900);
  const st = await modalState(c);
  if (st.cards) {
    await sleep(1400);
    await clickSelector(c, "#cards-skip", `真实点「今天先不选」(${tag})`);
    await waitFor(c, `document.getElementById("cards").classList.contains("hidden")`, { timeoutMs: 3000, poll: 10 });
    return true;
  }
  return false;
}

/** 某视口：reset 干净 → 任务条浮层 5 击 → 主场景截图 → 首购前后布局 → 后续购买跳变 */
async function runViewport(c, { w, h, mobile, tag, files, yFrac }) {
  const R = { tag };
  await ev(c, `window.__MOYU__.reset()`);
  await waitFor(c, `window.__MOYU__.state.totalClicks === 0`, { timeoutMs: 8000, poll: 40, label: "reset" }).catch(() => null);
  await sleep(1200);
  await clearModals(c, `reset-${tag}`); // reset 后今日卡可能自动弹：真实点击关
  await clearModals(c, `reset-${tag}-2`);
  const cardAuto = await ev(c, `!document.getElementById("cards").classList.contains("hidden")`);

  // 1) 任务条浮层 5 击（pointer-events:none 验证）
  const qb = await questBandProbe5(c, tag, files.quest);
  if (tag === "375") out.questBand375 = qb; else out.questBand1280 = qb;
  log(`${tag} 任务条：pe=${qb.pointerEvents} 覆盖带 5 击增量=${qb.inBand && qb.inBand.totalDelta} 带下=${qb.belowBand && qb.belowBand.delta} 占画布=${qb.pctOfCanvas}%`);

  // 2) 主场景
  const main = await captureViewport(c, "v" + tag, files.main);

  // 3) 首购前后布局（自然攒钱：戳 30 下）
  const beforeProbe = await layoutProbe(c);
  const beforeChild = await ev(c, CHILD_JS);
  const beforeFrame = (await recordFrameRetry(c)).frame;
  await shotScene(c, `${DIR}${files.beforeBuy}`, `${tag} 首购前`);
  await tapCanvas(c, 30, yFrac);
  await closeCardsIfOpen(c, tag);
  await sleep(300);
  const before2Probe = await layoutProbe(c);
  const before2Child = await ev(c, CHILD_JS);
  const before2Frame = (await recordFrameRetry(c)).frame;
  await shotScene(c, `${DIR}${files.beforeBuy2}`, `${tag} 首购前(攒钱后)`);
  await startLayoutSampler(c);
  const buy = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="coffee"]`, `${tag} 真实首购`, { settle: 0 });
  await sleep(1500);
  await stopLayoutSampler(c);
  const samples = await readLayoutSampler(c);
  const afterProbe = await layoutProbe(c);
  const afterChild = await ev(c, CHILD_JS);
  const afterFrame = (await recordFrameRetry(c)).frame;
  const jump = layoutJumpStats(samples);
  await shotScene(c, `${DIR}${files.afterBuy}`, `${tag} 首购后`);
  const jumpRes = { beforeProbe, before2Probe, afterProbe, before: beforeChild, before2: before2Child, after: afterChild,
    jump, buy: { rect: buy.rect, ok: buy.ok }, beforeFrame, before2Frame, afterFrame, cardAutoClosed: cardAuto,
    canvasDelta: +(afterProbe.canvas.h - before2Probe.canvas.h).toFixed(2), shopDelta: +(afterProbe.shop.h - before2Probe.shop.h).toFixed(2),
    hudDelta: +(afterProbe.hud.h - before2Probe.hud.h).toFixed(2), fabsDeltaY: +(afterProbe.fabs.y - before2Probe.fabs.y).toFixed(2),
    cardDeltaH: +(afterChild.cardH - before2Child.cardH).toFixed(2) };
  if (tag === "375") out.jump375 = jumpRes; else out.jump1280 = jumpRes;
  log(`${tag} 首购：canvas ${before2Probe.canvas.h}→${afterProbe.canvas.h} (Δ${jumpRes.canvasDelta})；shop ${before2Probe.shop.h}→${afterProbe.shop.h} (Δ${jumpRes.shopDelta})；card ${before2Child.cardH}→${afterChild.cardH} (Δ${jumpRes.cardDeltaH})`);
  save();

  // 4) 后续购买是否仍跳（grant 后真实点买 4 个升级，逐个测）
  await ev(c, `window.__MOYU__.grant(1e12)`);
  await sleep(500);
  const extraKey = tag === "375" ? "extra375" : "extra1280";
  const beforeExtraProbe = await layoutProbe(c);
  const beforeExtraChild = await ev(c, CHILD_JS);
  out[extraKey].before = { probe: beforeExtraProbe, child: beforeExtraChild };
  for (const id of ["coffee", "phone", "water", "toilet"]) {
    const lb = await layoutProbe(c);
    const lbChild = await ev(c, CHILD_JS);
    await startLayoutSampler(c);
    const sel = `#shop-cards .shop-card[data-upgrade="${id}"]`;
    const wheels = await wheelUntilVisibleX(c, sel, "#shop-cards", `买${id}`);
    const rec = await clickSelector(c, sel, `真实点击买 ${id}`, { settle: 0, scrollIntoView: false });
    await sleep(1300);
    await stopLayoutSampler(c);
    const smp = await readLayoutSampler(c);
    const la = await layoutProbe(c);
    const laChild = await ev(c, CHILD_JS);
    const j = layoutJumpStats(smp);
    out[extraKey].purchases.push({ id, wheels, clickOk: rec.ok, rect: rec.rect,
      beforeCanvas: lb.canvas.h, afterCanvas: la.canvas.h, beforeShop: lb.shop.h, afterShop: la.shop.h,
      beforeCardH: lb.cards[0] && lb.cards[0].h, afterCardH: la.cards[0] && la.cards[0].h,
      childBefore: lbChild, childAfter: laChild,
      jumpFrames: j && j.jumpFrames, frames: j && j.frames, canvasDelta: +(la.canvas.h - lb.canvas.h).toFixed(2) });
    await sleep(120);
  }
  const afterExtraProbe = await layoutProbe(c);
  const afterExtraChild = await ev(c, CHILD_JS);
  out[extraKey].after = { probe: afterExtraProbe, child: afterExtraChild, frame: (await recordFrameRetry(c)).frame };
  out[extraKey].totalCanvasDelta = +(afterExtraProbe.canvas.h - beforeExtraProbe.canvas.h).toFixed(2);
  out[extraKey].totalShopDelta = +(afterExtraProbe.shop.h - beforeExtraProbe.shop.h).toFixed(2);
  out[extraKey].shot = await shotScene(c, `${DIR}${files.extra}`, `${tag} 后续购买后`);
  log(`${tag} 后续购买总Δ：canvas ${out[extraKey].totalCanvasDelta} shop ${out[extraKey].totalShopDelta}；逐项=${JSON.stringify(out[extraKey].purchases.map((p) => [p.id, p.canvasDelta]))}`);
  save();
  return R;
}

async function run() {
  await runChrome(async ({ port }) => {
    const c = await openPage(port);
    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE);
      await boot(c);
      out.version = { viaFetch: await ev(c, `fetch("/updates.json").then(r => r.json()).then(j => ({ version: j.version, date: j.date }))`), devHook: await ev(c, `typeof window.__MOYU__`) };
      await clearModals(c, "boot");

      // 375×667
      await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
      await sleep(1200);
      await runViewport(c, { w: 375, h: 667, mobile: true, tag: "375", yFrac: 0.55,
        files: { quest: "B00-quest-overlay-375.png", main: "B01-main-375.png", beforeBuy: "B02-first-buy-before-375.png",
          beforeBuy2: "B02b-first-buy-before2-375.png", afterBuy: "B03-first-buy-after-375.png", extra: "B04-after-extra-buys-375.png" } });

      // 1280×800
      await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
      await sleep(1200);
      await runViewport(c, { w: 1280, h: 800, mobile: false, tag: "1280", yFrac: 0.5,
        files: { quest: "C00-quest-overlay-1280.png", main: "C01-main-1280.png", beforeBuy: "C02-first-buy-before-1280.png",
          beforeBuy2: "C02b-first-buy-before2-1280.png", afterBuy: "C03-first-buy-after-1280.png", extra: "C04-after-extra-buys-1280.png" } });

      // 线上 v1.0.9 对照（真实 390×844 新标签）
      const prod = await (async () => {
        const c2 = await openPage(port);
        try {
          await setViewport(c2, { w: 390, h: 844, dsf: 2, mobile: true });
          await goto(c2, ONLINE);
          for (let i = 0; i < 240; i++) { const r = await ev(c2, `!!document.getElementById("stage")`); if (r === true) break; await sleep(80); }
          await sleep(1800);
          await installHooks(c2);
          await installRecorder(c2);
          const version = await ev(c2, `fetch("/moyu/updates.json").then(r => r.json()).then(j => ({ version: j.version, date: j.date }))`).catch(() => null);
          const clean = await clearModals(c2, "online");
          if (!clean.clean) throw new Error(`线上模态关不掉: ${JSON.stringify(clean.state)}`);
          const ui = await uiMeasure(c2);
          const probe = await layoutProbe(c2);
          const rec = await recordFrame(c2, { ms: 130 });
          await shotScene(c2, `${DIR}E01-online-main-390.png`, "线上 v1.0.9 主场景");
          return { version, devHookType: await ev(c2, `typeof window.__MOYU__`), ui, probe, frame: rec.frame, modalsAfterClear: await modalState(c2) };
        } finally { c2.close(); }
      })();
      out.prod = prod;
      log(`线上：${JSON.stringify(prod.version)} devHook=${prod.devHookType} canvas=${prod.ui.canvas.h}`);

      out.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();
    } finally {
      c.close();
    }
  }, { timeoutMs: 420_000 });
}

await run();
out.finishedAt = new Date().toISOString();
save();
console.log("\n=== SUPP DONE ===", "shots:", shots.length, "input:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));