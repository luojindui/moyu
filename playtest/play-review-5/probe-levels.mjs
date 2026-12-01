// 第五轮补充：升级到里程碑等级（Lv5/10）时 .shop-next 文本变长，33px 预留是否还够？
// 若不够 → 卡片会再次长高（首购已修，但里程碑等级可能复发）。全程真实点击 + 逐帧布局采样。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep, clickSelector, clearModals, shotScene,
  installHooks, readHooks, installRecorder, recordFrame, shots, inputLog, stateSnapshot, uiMeasure, wheelAt,
} from "./lib.mjs";
import { layoutProbe, installLayoutSampler, startLayoutSampler, stopLayoutSampler, readLayoutSampler, layoutJumpStats } from "./lib4.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const out = { levels390: {}, levels375: {}, errors: [] };
const save = () => writeFileSync(`${DIR}levels.json`, JSON.stringify({ ...out, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);

const CARD_JS = `(() => {
  const cards = [...document.querySelectorAll('#shop-cards .shop-card')];
  const R = (el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { h: +b.height.toFixed(2), fs: cs.fontSize, lh: cs.lineHeight, minH: cs.minHeight }; };
  return { canvasH: document.getElementById('stage').getBoundingClientRect().height,
    shopH: +document.getElementById('shop').getBoundingClientRect().height.toFixed(2),
    cards: cards.map((el) => { const b = el.getBoundingClientRect(); const nx = el.querySelector('.shop-next');
      return { id: el.dataset.upgrade, h: +b.height.toFixed(2), nextText: nx.textContent, nextH: +nx.getBoundingClientRect().height.toFixed(2),
        nextLh: getComputedStyle(nx).lineHeight, nextMinH: getComputedStyle(nx).minHeight,
        nextLines: +(nx.getBoundingClientRect().height / parseFloat(getComputedStyle(nx).lineHeight)).toFixed(2),
        level: (el.querySelector('.shop-level') || {}).textContent || '' }; }) };
})()`;
const MAX_JS = `(() => { const arr=[...document.querySelectorAll('#shop-cards .shop-card')];
  return { maxCardH: Math.max(...arr.map(e=>e.getBoundingClientRect().height)), maxNextH: Math.max(...arr.map(e=>e.querySelector('.shop-next').getBoundingClientRect().height)) }; })()`;

async function boot(c) {
  await installHooks(c); await installRecorder(c); await installLayoutSampler(c);
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 20000, label: "__MOYU__" });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 25000, label: "sprites" });
  await sleep(500);
}
async function recordFrameRetry(c, tries = 10) {
  for (let i = 0; i < tries; i++) {
    const rec = await recordFrame(c, { ms: 120 });
    if (rec && rec.frame && rec.frame.length > 40) return rec;
    await sleep(90);
  }
  return { frames: 0, frame: [] };
}
async function wheelUntilVisibleX(c, sel, containerSel, label) {
  for (let i = 0; i < 26; i++) {
    const box = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !cont) return null;
      const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      const fully = a.x >= b.x + 1 && a.x + a.width <= b.x + b.width - 1;
      const dir = a.x < b.x ? -1 : 1;
      return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, fully, dir }; })()`);
    if (!box) return -1;
    if (box.fully) return i;
    await wheelAt(c, box.cx, box.cy, box.dir * 260, 0, `${label}-w${i + 1}`, { settle: 150 });
  }
  return -1;
}

/** 真实点买同一个升级 N 次，记录每次购买前后卡片/画布高度 + 逐帧跳变 */
async function buyN(c, tag, id, n) {
  const res = [];
  for (let i = 0; i < n; i++) {
    const before = await ev(c, CARD_JS);
    const beforeProbe = await layoutProbe(c);
    const sel = `#shop-cards .shop-card[data-upgrade="${id}"]`;
    await wheelUntilVisibleX(c, sel, "#shop-cards", `买${id}Lv${i + 1}`);
    const vis = await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.getElementById("shop-cards");
      if (!el || !cont) return false; const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      return a.x >= b.x + 1 && a.x + a.width <= b.x + b.width - 1; })()`);
    if (!vis) { await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: "nearest", inline: "center" }); return 1; })()`); await sleep(150); }
    await startLayoutSampler(c);
    const rec = await clickSelector(c, sel, `真实点击 ${id} 第${i + 1} 次`, { settle: 0, scrollIntoView: false });
    await sleep(1200);
    await stopLayoutSampler(c);
    const smp = await readLayoutSampler(c);
    const after = await ev(c, CARD_JS);
    const afterProbe = await layoutProbe(c);
    const j = layoutJumpStats(smp);
    const st = await stateSnapshot(c);
    res.push({ n: i + 1, clickOk: rec.ok, level: st.levels[id] || 0,
      beforeCanvas: beforeProbe.canvas.h, afterCanvas: afterProbe.canvas.h, canvasDelta: +(afterProbe.canvas.h - beforeProbe.canvas.h).toFixed(2),
      beforeShop: beforeProbe.shop.h, afterShop: afterProbe.shop.h, shopDelta: +(afterProbe.shop.h - beforeProbe.shop.h).toFixed(2),
      beforeMaxCardH: before.cards[0].h ? Math.max(...before.cards.map(x => x.h)) : null,
      afterMaxCardH: Math.max(...after.cards.map(x => x.h)),
      beforeMaxNextH: Math.max(...before.cards.map(x => x.nextH)), afterMaxNextH: Math.max(...after.cards.map(x => x.nextH)),
      target: (() => { const b = before.cards.find(x => x.id === id), a = after.cards.find(x => x.id === id);
        return { before: b, after: a }; })(),
      jumpFrames: j && j.jumpFrames, frames: j && j.frames, worst: j && j.worstFrameJump });
    log(`  ${tag} ${id} Lv${st.levels[id]}: canvas ${beforeProbe.canvas.h}→${afterProbe.canvas.h} (Δ${res[res.length - 1].canvasDelta}); maxCard ${res[res.length - 1].beforeMaxCardH}→${res[res.length - 1].afterMaxCardH}; maxNextH ${res[res.length - 1].beforeMaxNextH}→${res[res.length - 1].afterMaxNextH}; 行数 ${before.cards.find(x => x.id === id).nextLines}→${after.cards.find(x => x.id === id).nextLines}`);
    await sleep(120);
  }
  return res;
}

async function run() {
  await runChrome(async ({ port }) => {
    const c = await openPage(port);
    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE); await boot(c); await clearModals(c, "boot");
      await ev(c, `window.__MOYU__.grant(1e12)`); await sleep(600);
      out.levels390.before = await ev(c, CARD_JS);
      out.levels390.coffeeDetail = [];
      for (let i = 0; i < 7; i++) {
        const lvBefore = (await stateSnapshot(c)).levels["coffee"] || 0;
        const b = await ev(c, CARD_JS);
        const bp = await layoutProbe(c);
        const sel = `#shop-cards .shop-card[data-upgrade="coffee"]`;
        const vis = await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.getElementById("shop-cards");
          if (!el || !cont) return false; const a = el.getBoundingClientRect(); const c2 = cont.getBoundingClientRect();
          return a.x >= c2.x + 1 && a.x + a.width <= c2.x + c2.width - 1; })()`);
        if (!vis) { await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: "nearest", inline: "center" }); return 1; })()`); await sleep(150); }
        await startLayoutSampler(c);
        const rec = await clickSelector(c, sel, `真实点击 coffee 第${i + 1} 次`, { settle: 0, scrollIntoView: false });
        await sleep(1300);
        await stopLayoutSampler(c);
        const smp = await readLayoutSampler(c);
        const a = await ev(c, CARD_JS);
        const ap = await layoutProbe(c);
        const lvAfter = (await stateSnapshot(c)).levels["coffee"] || 0;
        const j = layoutJumpStats(smp);
        out.levels390.coffeeDetail.push({ attempt: i + 1, clickOk: rec.ok, lvBefore, lvAfter, bought: lvAfter > lvBefore,
          canvas: [bp.canvas.h, ap.canvas.h], shop: [bp.shop.h, ap.shop.h],
          maxCardH: [Math.max(...b.cards.map(x => x.h)), Math.max(...a.cards.map(x => x.h))],
          maxNextH: [Math.max(...b.cards.map(x => x.nextH)), Math.max(...a.cards.map(x => x.nextH))],
          coffeeCard: [b.cards.find(x => x.id === "coffee"), a.cards.find(x => x.id === "coffee")],
          jumpFrames: j && j.jumpFrames, worst: j && j.worstFrameJump });
        log(`390 coffee 第${i + 1} 击: Lv${lvBefore}→Lv${lvAfter} canvas ${bp.canvas.h}→${ap.canvas.h} maxCard ${Math.max(...b.cards.map(x => x.h))}→${Math.max(...a.cards.map(x => x.h))} coffeeNextH ${b.cards.find(x => x.id === "coffee").nextH}→${a.cards.find(x => x.id === "coffee").nextH} lines ${b.cards.find(x => x.id === "coffee").nextLines}→${a.cards.find(x => x.id === "coffee").nextLines}`);
        await sleep(150);
        if (lvAfter >= 5) break;
      }
      out.levels390.after = await ev(c, CARD_JS);
      out.levels390.afterProbe = await layoutProbe(c);
      await shotScene(c, `${DIR}L01-lv5-390.png`, "390 coffee Lv5 文案");
      save();

      // 375（10px 字体，最坏情况）
      await ev(c, `window.__MOYU__.reset()`);
      await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
      await sleep(1200); await clearModals(c, "375");
      await ev(c, `window.__MOYU__.grant(1e12)`); await sleep(600);
      out.levels375.before = await ev(c, CARD_JS);
      out.levels375.coffeeDetail = [];
      for (let i = 0; i < 7; i++) {
        const lvBefore = (await stateSnapshot(c)).levels["coffee"] || 0;
        const b = await ev(c, CARD_JS); const bp = await layoutProbe(c);
        const sel = `#shop-cards .shop-card[data-upgrade="coffee"]`;
        const vis = await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.getElementById("shop-cards");
          if (!el || !cont) return false; const a = el.getBoundingClientRect(); const c2 = cont.getBoundingClientRect();
          return a.x >= c2.x + 1 && a.x + a.width <= c2.x + c2.width - 1; })()`);
        if (!vis) { await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: "nearest", inline: "center" }); return 1; })()`); await sleep(150); }
        await startLayoutSampler(c);
        const rec = await clickSelector(c, sel, `真实点击 coffee 第${i + 1} 次(375)`, { settle: 0, scrollIntoView: false });
        await sleep(1300);
        await stopLayoutSampler(c);
        const smp = await readLayoutSampler(c); const a = await ev(c, CARD_JS); const ap = await layoutProbe(c);
        const lvAfter = (await stateSnapshot(c)).levels["coffee"] || 0; const j = layoutJumpStats(smp);
        out.levels375.coffeeDetail.push({ attempt: i + 1, lvBefore, lvAfter, bought: lvAfter > lvBefore,
          canvas: [bp.canvas.h, ap.canvas.h], shop: [bp.shop.h, ap.shop.h],
          maxCardH: [Math.max(...b.cards.map(x => x.h)), Math.max(...a.cards.map(x => x.h))],
          coffeeCard: [b.cards.find(x => x.id === "coffee"), a.cards.find(x => x.id === "coffee")], jumpFrames: j && j.jumpFrames });
        log(`375 coffee 第${i + 1} 击: Lv${lvBefore}→Lv${lvAfter} canvas ${bp.canvas.h}→${ap.canvas.h} coffeeNextH ${b.cards.find(x => x.id === "coffee").nextH}→${a.cards.find(x => x.id === "coffee").nextH}`);
        await sleep(150);
        if (lvAfter >= 5) break;
      }
      out.levels375.after = await ev(c, CARD_JS);
      out.levels375.afterProbe = await layoutProbe(c);
      await shotScene(c, `${DIR}L02-lv5-375.png`, "375 Lv5 文案");
      save();
      out.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();
    } finally { c.close(); }
  }, { timeoutMs: 300_000 });
}

await run();
out.finishedAt = new Date().toISOString();
save();
console.log("\n=== LEVELS DONE ===", "input:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));