// 第五轮细节探针：卡片逐子元素高度（为什么 grant 后卡片 -3px）、买齐 9 个升级时布局是否稳定（390/375）、
// 商店提示条占位、.shop-next 预留空白量。全程真实输入（点击/滚轮）。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickAt, clickSelector, clearModals, shotScene, wheelAt,
  installHooks, readHooks, installRecorder, recordFrame, shots, inputLog, stateSnapshot, uiMeasure,
} from "./lib.mjs";
import { layoutProbe, installLayoutSampler, startLayoutSampler, stopLayoutSampler, readLayoutSampler, layoutJumpStats } from "./lib4.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const out = { probe390: {}, probe375: {}, errors: [], notes: [] };
const save = () => writeFileSync(`${DIR}probe.json`, JSON.stringify({ ...out, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);

const IDS = ["coffee", "phone", "water", "toilet", "chair", "group", "meeting", "deep", "retire"];

const CARDS_JS = `(() => {
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { h: +b.height.toFixed(2), w: +b.width.toFixed(2), fs: cs.fontSize, lh: cs.lineHeight, pos: cs.position, disp: cs.display, minH: cs.minHeight }; };
  const cards = [...document.querySelectorAll('#shop-cards .shop-card')].map((el) => {
    const b = el.getBoundingClientRect(); const nx = el.querySelector('.shop-next');
    return { id: el.dataset.upgrade, h: +b.height.toFixed(2), nextText: nx.textContent, nextH: +nx.getBoundingClientRect().height.toFixed(2),
      nextScrollH: nx.scrollHeight, nextMinH: getComputedStyle(nx).minHeight, affordable: el.classList.contains('affordable'),
      children: [...el.children].map((ch) => ({ cls: String(ch.className), text: (ch.textContent || '').slice(0, 36), ...R(ch) })) };
  });
  const hint = document.getElementById('shop-hint');
  const hb = hint ? hint.getBoundingClientRect() : null;
  const shop = document.getElementById('shop');
  const sb = shop.getBoundingClientRect();
  const cardsBox = document.getElementById('shop-cards').getBoundingClientRect();
  return { cards, canvasH: document.getElementById('stage').getBoundingClientRect().height, shopH: +sb.height.toFixed(2),
    hudH: document.getElementById('hud').getBoundingClientRect().height, fabsY: document.getElementById('fabs').getBoundingClientRect().y,
    hint: hint ? { h: +hb.height.toFixed(2), cls: String(hint.className), display: getComputedStyle(hint).display, opacity: getComputedStyle(hint).opacity,
      y: +hb.y.toFixed(2) } : null,
    hintH: hb ? +hb.height.toFixed(2) : null, cardsBox: { y: +cardsBox.y.toFixed(2), h: +cardsBox.height.toFixed(2) },
    shopInnerH: +sb.height.toFixed(2), bodyClass: document.body.className };
})()`;

async function boot(c) {
  await installHooks(c);
  await installRecorder(c);
  await installLayoutSampler(c);
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 20000, label: "__MOYU__" });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 25000, label: "sprites" });
  await sleep(500);
}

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

function diffCards(a, b) {
  const d = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (Math.abs(a[i].h - b[i].h) > 0.005) d.push({ id: a[i].id, before: a[i].h, after: b[i].h, delta: +(b[i].h - a[i].h).toFixed(2) });
  }
  return d;
}
function childDiffs(a, b) {
  const res = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const ca = a[i].children, cb = b[i].children;
    for (let j = 0; j < Math.min(ca.length, cb.length); j++) {
      if (Math.abs(ca[j].h - cb[j].h) > 0.02) res.push({ card: a[i].id, child: ca[j].cls, before: ca[j].h, after: cb[j].h, delta: +(cb[j].h - ca[j].h).toFixed(2), textBefore: ca[j].text, textAfter: cb[j].text });
    }
  }
  return res;
}

async function buyAll(c, tag) {
  const purchases = [];
  for (const id of IDS) {
    const lbProbe = await layoutProbe(c);
    const lb = await ev(c, CARDS_JS);
    const sel = `#shop-cards .shop-card[data-upgrade="${id}"]`;
    let wheels = await wheelUntilVisibleX(c, sel, "#shop-cards", `买${id}`);
    // 兜底：滚轮没滚到位时用"只读滚动"（原生 scrollIntoView，仅视图滚动，不点 DOM）
    const vis = await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.getElementById("shop-cards");
      if (!el || !cont) return false; const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      return a.x >= b.x + 1 && a.x + a.width <= b.x + b.width - 1; })()`);
    if (!vis) { await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: "nearest", inline: "center" }); return 1; })()`); await sleep(120); wheels = -2; }
    await startLayoutSampler(c);
    const rec = await clickSelector(c, sel, `真实点击买 ${id}(${tag})`, { settle: 0, scrollIntoView: false });
    await sleep(1200);
    await stopLayoutSampler(c);
    const smp = await readLayoutSampler(c);
    const la = await ev(c, CARDS_JS);
    const j = layoutJumpStats(smp);
    purchases.push({ id, wheels, clickOk: rec.ok, beforeCanvas: lbProbe.canvas.h, afterCanvas: (await layoutProbe(c)).canvas.h,
      beforeShop: lbProbe.shop.h, afterShop: (await layoutProbe(c)).shop.h,
      cardDelta: diffCards(lb.cards, la.cards), childDeltas: childDiffs(lb.cards, la.cards),
      maxNextH: Math.max(...la.cards.map((x) => x.nextH)),
      jumpFrames: j && j.jumpFrames, frames: j && j.frames, worst: j && j.worstFrameJump });
    await sleep(120);
  }
  return purchases;
}

async function run() {
  await runChrome(async ({ port }) => {
    const c = await openPage(port);
    try {
      /* ---------- 390：grant 前/后逐子元素 ---------- */
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE);
      await boot(c);
      await clearModals(c, "boot");
      out.version = { viaFetch: await ev(c, `fetch("/updates.json").then(r => r.json()).then(j => ({ version: j.version, date: j.date }))`), devHook: await ev(c, `typeof window.__MOYU__`) };
      out.probe390.before = await ev(c, CARDS_JS);
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(700);
      out.probe390.afterGrant = await ev(c, CARDS_JS);
      out.probe390.cardDeltasGrant = diffCards(out.probe390.before.cards, out.probe390.afterGrant.cards);
      out.probe390.childDeltasGrant = childDiffs(out.probe390.before.cards, out.probe390.afterGrant.cards);
      log(`390 grant 前后：canvas ${out.probe390.before.canvasH}→${out.probe390.afterGrant.canvasH}；card Δ=${JSON.stringify(out.probe390.cardDeltasGrant)}`);
      log(`390 grant 子元素 Δ=${JSON.stringify(out.probe390.childDeltasGrant)}`);
      // 买齐 9 个升级
      out.probe390.purchases = await buyAll(c, "390");
      out.probe390.after = await ev(c, CARDS_JS);
      log(`390 买齐 9 个：canvas ${out.probe390.purchases[0].beforeCanvas}→${out.probe390.after.canvasH}；最大 cardΔ=${JSON.stringify(out.probe390.purchases.map((p) => p.cardDelta))}`);
      save();

      /* ---------- 375：grant 后买齐 9 个（10px 字体最坏情况） ---------- */
      await ev(c, `window.__MOYU__.reset()`);
      await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
      await sleep(1200);
      await clearModals(c, "375");
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(700);
      out.probe375.before = await ev(c, CARDS_JS);
      out.probe375.canvasHBefore = out.probe375.before.canvasH;
      out.probe375.purchases = await buyAll(c, "375");
      out.probe375.after = await ev(c, CARDS_JS);
      out.probe375.totalCanvasDelta = +(out.probe375.after.canvasH - out.probe375.before.canvasH).toFixed(2);
      log(`375 买齐 9 个：canvas ${out.probe375.before.canvasH}→${out.probe375.after.canvasH} (Δ${out.probe375.totalCanvasDelta})；逐购 canvas=${JSON.stringify(out.probe375.purchases.map((p) => [p.id, p.afterCanvas - p.beforeCanvas]))}`);
      save();
      out.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();
    } finally {
      c.close();
    }
  }, { timeoutMs: 360_000 });
}

await run();
out.finishedAt = new Date().toISOString();
save();
console.log("\n=== PROBE DONE ===", "input:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));