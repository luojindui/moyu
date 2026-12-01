// 第五轮补充：390 把「会议」升到 Lv5，观察 .shop-next 变 3 行时行高是否变化（33px 预留的边角风险）。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep, clickSelector, clearModals,
  installHooks, readHooks, installRecorder, recordFrame, shots, inputLog, stateSnapshot,
} from "./lib.mjs";
import { layoutProbe, installLayoutSampler, startLayoutSampler, stopLayoutSampler, readLayoutSampler, layoutJumpStats } from "./lib4.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const out = { sequences: {}, errors: [] };
const save = () => writeFileSync(`${DIR}meeting.json`, JSON.stringify({ ...out, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);

const CARD_JS = `(() => {
  const cards = [...document.querySelectorAll('#shop-cards .shop-card')];
  return { canvasH: document.getElementById('stage').getBoundingClientRect().height,
    shopH: +document.getElementById('shop').getBoundingClientRect().height.toFixed(2),
    cards: cards.map((el) => { const b = el.getBoundingClientRect(); const nx = el.querySelector('.shop-next');
      const lh = parseFloat(getComputedStyle(nx).lineHeight);
      return { id: el.dataset.upgrade, h: +b.height.toFixed(2), nextText: nx.textContent,
        nextH: +nx.getBoundingClientRect().height.toFixed(2), nextLines: +(nx.getBoundingClientRect().height / lh).toFixed(2),
        nextLh: getComputedStyle(nx).lineHeight, valueText: (el.querySelector('.shop-value') || {}).textContent || '',
        remainText: (el.querySelector('.shop-remain') || {}).textContent || '', level: (el.querySelector('.shop-level') || {}).textContent || '' }; }) };
})()`;

async function boot(c) {
  await installHooks(c); await installRecorder(c); await installLayoutSampler(c);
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
      const fully = a.x >= b.x + 1 && a.x + a.width <= b.x + b.width - 1;
      const dir = a.x < b.x ? -1 : 1;
      return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, fully, dir }; })()`);
    if (!box) return -1;
    if (box.fully) return i;
    await wheelAt(c, box.cx, box.cy, box.dir * 260, 0, `${label}-w${i + 1}`, { settle: 150 });
  }
  return -1;
}
async function wheelAt2(c, x, y, dx, dy, label) {
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0, pointerType: "mouse" });
  await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: dx, deltaY: dy, button: "none", buttons: 0, pointerType: "mouse" });
  await sleep(150);
}
globalThis.wheelAt = wheelAt2;

async function run() {
  await runChrome(async ({ port }) => {
    const c = await openPage(port);
    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE); await boot(c); await clearModals(c, "boot");
      await ev(c, `window.__MOYU__.grant(1e12)`); await sleep(700);
      for (const ID of ["water", "chair", "retire", "meeting", "group", "deep", "toilet", "phone", "coffee"]) {
      out.sequences[ID] = [];
      for (let i = 0; i < 8; i++) {
        const lvBefore = (await stateSnapshot(c)).levels[ID] || 0;
        if (lvBefore >= 5) break;
        const b = await ev(c, CARD_JS); const bp = await layoutProbe(c);
        const sel = `#shop-cards .shop-card[data-upgrade="${ID}"]`;
        await wheelUntilVisibleX(c, sel, "#shop-cards", `meetingLv${i + 1}`);
        const vis = await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.getElementById("shop-cards");
          if (!el || !cont) return false; const a = el.getBoundingClientRect(); const c2 = cont.getBoundingClientRect();
          return a.x >= c2.x + 1 && a.x + a.width <= c2.x + c2.width - 1; })()`);
        if (!vis) { await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: "nearest", inline: "center" }); return 1; })()`); await sleep(150); }
        await startLayoutSampler(c);
        const rec = await clickSelector(c, sel, `真实点击 meeting 第${i + 1} 次`, { settle: 0, scrollIntoView: false });
        await sleep(1300);
        await stopLayoutSampler(c);
        const smp = await readLayoutSampler(c);
        const a = await ev(c, CARD_JS); const ap = await layoutProbe(c);
        const lvAfter = (await stateSnapshot(c)).levels["meeting"] || 0;
        const j = layoutJumpStats(smp);
        const before = b.cards.find(x => x.id === ID), after = a.cards.find(x => x.id === ID);
        out.sequences[ID].push({ attempt: i + 1, clickOk: rec.ok, lvBefore, lvAfter, bought: lvAfter > lvBefore,
          canvas: [bp.canvas.h, ap.canvas.h], shop: [bp.shop.h, ap.shop.h],
          maxCardH: [Math.max(...b.cards.map(x => x.h)), Math.max(...a.cards.map(x => x.h))],
          maxNextH: [Math.max(...b.cards.map(x => x.nextH)), Math.max(...a.cards.map(x => x.nextH))],
          meeting: { before, after }, jumpFrames: j && j.jumpFrames, worst: j && j.worstFrameJump });
        log(`${ID} 第${i + 1} 击 Lv${lvBefore}→Lv${lvAfter}: canvas ${bp.canvas.h}→${ap.canvas.h}; 会议卡 h ${before.h}→${after.h}; nextH ${before.nextH}→${after.nextH} (${before.nextLines}→${after.nextLines} 行); 星标 ${JSON.stringify(before.valueText)}→${JSON.stringify(after.valueText)}; 行高 ${Math.max(...b.cards.map(x => x.h))}→${Math.max(...a.cards.map(x => x.h))}`);
        await sleep(150);
      }
      }
      out.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();
    } finally { c.close(); }
  }, { timeoutMs: 240_000 });
}
await run();
out.finishedAt = new Date().toISOString();
save();
console.log("\n=== MEETING DONE ===");