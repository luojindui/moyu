// 第四轮补充探针：首购跳变根因（逐子元素高度）、375 首购跳变、任务条覆盖带（375/1280）、
// 老板答对（+90）结算截图与可见时长。全程真实输入，截图前断言 6 模态 hidden。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickAt, clickSelector, hitTest, modalState, clearModals, shotScene, shotPanel,
  installHooks, readHooks, lastModalDelta, installRecorder, recordFrame,
  installBossObserver, readBossObserver, shots, inputLog, stateSnapshot, uiMeasure,
} from "./lib.mjs";
import { layoutProbe, installLayoutSampler, wheelUntilVisible } from "./lib4.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const out = { startedAt: new Date().toISOString(), childProbe: {}, jump375: {}, questBand375: {}, questBand1280: {}, bossCorrect: [], shots: [] };
const save = () => writeFileSync(`${DIR}supp.json`, JSON.stringify({ ...out, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);
const isOpenJs = (id) => `!document.getElementById("${id}").classList.contains("hidden")`;

const CHILD_JS = `(() => {
  const card = document.querySelector('#shop-cards .shop-card[data-upgrade="coffee"]');
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2),
      lh: cs.lineHeight, fs: cs.fontSize, pos: cs.position, disp: cs.display }; };
  const lv = card.querySelector('.shop-level');
  return {
    card: R(card), cardH: card.getBoundingClientRect().height,
    children: [...card.children].map((el) => ({ cls: String(el.className), text: (el.textContent || '').slice(0, 40), ...R(el) })),
    level: { ...R(lv), css: { position: getComputedStyle(lv).position, display: getComputedStyle(lv).display, minHeight: getComputedStyle(lv).minHeight } },
    shopH: document.getElementById('shop').getBoundingClientRect().height,
    canvasH: document.getElementById('stage').getBoundingClientRect().height,
    hudH: document.getElementById('hud').getBoundingClientRect().height,
    fabsY: document.getElementById('fabs').getBoundingClientRect().y,
    shopNext: (() => { const el = card.querySelector('.shop-next'); return { text: el.textContent, h: el.getBoundingClientRect().height,
      numLines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight || '16.25')) }; })(),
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

/** 真实戳 N 下（画布中部，避开任务条覆盖带） */
async function tapCanvas(c, n, yFrac = 0.5) {
  const ui = await uiMeasure(c);
  const cv = ui.canvas;
  for (let i = 0; i < n; i++) {
    await clickAt(c, cv.x + cv.w * (0.35 + 0.1 * (i % 4)), cv.y + cv.h * yFrac, `戳#${i + 1}`);
    await sleep(110);
  }
}

async function closeCardsIfOpen(c, tag) {
  const st = await modalState(c);
  if (st.cards) {
    await sleep(1400);
    await clickSelector(c, "#cards-skip", `真实点「今天先不选」(${tag})`);
    await waitFor(c, `document.getElementById("cards").classList.contains("hidden")`, { timeoutMs: 3000, poll: 10 });
    return true;
  }
  return false;
}

async function questBandProbe(c, tag, shotFile) {
  const p = await layoutProbe(c);
  const res = { tag, quest: p.quest, canvas: p.canvas, overlap: p.questOverlapCanvas };
  if (p.quest && p.questOverlapCanvas && p.questOverlapCanvas.h > 1) {
    const ov = p.questOverlapCanvas;
    const inX = ov.x + ov.w / 2, inY = ov.y + ov.h / 2;
    const before = (await stateSnapshot(c)).totalClicks;
    const hitIn = await hitTest(c, inX, inY);
    await clickAt(c, inX, inY, `任务条覆盖带点击(${tag})`);
    await sleep(160);
    const mid = (await stateSnapshot(c)).totalClicks;
    const outY = Math.min(p.canvas.y + p.canvas.h - 8, ov.y + ov.h + 14);
    const hitOut = await hitTest(c, inX, outY);
    await clickAt(c, inX, outY, `任务条下方画布点击(${tag})`);
    await sleep(160);
    const after = (await stateSnapshot(c)).totalClicks;
    Object.assign(res, {
      inBand: { x: +inX.toFixed(1), y: +inY.toFixed(1), hit: hitIn, clicksDelta: mid - before },
      belowBand: { x: +inX.toFixed(1), y: +outY.toFixed(1), hit: hitOut, clicksDelta: after - mid },
      coveredAreaPctOfCanvas: +((ov.area / (p.canvas.w * p.canvas.h)) * 100).toFixed(2),
    });
    if (shotFile) await shotScene(c, `${DIR}${shotFile}`, `任务条浮层(${tag})`);
  }
  return res;
}

async function run() {
  await runChrome(async ({ port }) => {
    const c = await openPage(port);
    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE);
      await boot(c);
      await clearModals(c, "boot");

      /* ---------- A) 首购跳变根因：卡片逐子元素高度 ---------- */
      out.childProbe.before = await ev(c, CHILD_JS);
      await tapCanvas(c, 30);
      await sleep(700);
      out.childProbe.cardsAutoOpenAt390 = await closeCardsIfOpen(c, "390");
      out.childProbe.before2 = await ev(c, CHILD_JS);
      const buy = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="coffee"]`, "真实首购(根因探针)", { settle: 0, scrollIntoView: false });
      await sleep(1300);
      out.childProbe.after = await ev(c, CHILD_JS);
      out.childProbe.buy = { rect: buy.rect, ok: buy.ok };
      out.childProbe.stateAfter = await stateSnapshot(c);
      log(`子元素探针：卡片 ${out.childProbe.before2.cardH} → ${out.childProbe.after.cardH}; shop ${out.childProbe.before2.shopH} → ${out.childProbe.after.shopH}`);
      save();

      /* ---------- B) 375 任务条覆盖带 + 首购跳变 ---------- */
      await ev(c, `window.__MOYU__.reset()`);
      await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
      await sleep(900);
      await clearModals(c, "375");
      out.questBand375 = await questBandProbe(c, "375", "B00-quest-overlay-375.png");
      const q375 = out.questBand375;
      // 375 首购跳变
      out.jump375.beforeProbe = await layoutProbe(c);
      await shotScene(c, `${DIR}B02-first-buy-before-375.png`, "375 首购前");
      await tapCanvas(c, 30, 0.55);
      await sleep(900);
      out.jump375.cardsAutoOpen = await closeCardsIfOpen(c, "375");
      await sleep(300);
      out.jump375.before = await ev(c, CHILD_JS);
      out.jump375.beforeProbe2 = await layoutProbe(c);
      const buy375 = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="coffee"]`, "375 真实首购", { settle: 0 });
      await sleep(1300);
      out.jump375.after = await ev(c, CHILD_JS);
      out.jump375.afterProbe = await layoutProbe(c);
      out.jump375.buy = { rect: buy375.rect, ok: buy375.ok };
      await shotScene(c, `${DIR}B03-first-buy-after-375.png`, "375 首购后");
      log(`375 首购：canvas ${out.jump375.beforeProbe2.canvas.h} → ${out.jump375.afterProbe.canvas.h}; shop ${out.jump375.beforeProbe2.shop.h} → ${out.jump375.afterProbe.shop.h}`);
      save();

      /* ---------- C) 1280 任务条覆盖带 ---------- */
      await ev(c, `window.__MOYU__.reset()`);
      await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
      await sleep(1200);
      await clearModals(c, "1280");
      out.questBand1280 = await questBandProbe(c, "1280", "C00-quest-overlay-1280.png");
      log(`1280 任务条覆盖：${JSON.stringify(out.questBand1280.overlap)}`);
      save();

      /* ---------- C2) 1280 首购跳变 ---------- */
      out.jump1280 = {};
      await clearModals(c, "1280-pre-jump");
      out.jump1280.beforeProbe = await layoutProbe(c);
      await tapCanvas(c, 30, 0.5);
      await sleep(900);
      out.jump1280.cardsAutoOpen = await closeCardsIfOpen(c, "1280");
      await sleep(300);
      out.jump1280.before = await ev(c, CHILD_JS);
      out.jump1280.beforeProbe2 = await layoutProbe(c);
      const buy1280 = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="coffee"]`, "1280 真实首购", { settle: 0 });
      await sleep(1300);
      out.jump1280.after = await ev(c, CHILD_JS);
      out.jump1280.afterProbe = await layoutProbe(c);
      out.jump1280.buy = { rect: buy1280.rect, ok: buy1280.ok };
      await shotScene(c, `${DIR}C02-first-buy-after-1280.png`, "1280 首购后");
      log(`1280 首购：canvas ${out.jump1280.beforeProbe2.canvas.h} → ${out.jump1280.afterProbe.canvas.h}; shop ${out.jump1280.beforeProbe2.shop.h} → ${out.jump1280.afterProbe.shop.h}`);
      save();

      /* ---------- D) 老板答对（+90）两轮：真实点击 + 结果截图 + 可见时长 ---------- */
      await ev(c, `window.__MOYU__.reset()`);
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await sleep(1200);
      await clearModals(c, "pre-boss"); // reset 后今日卡会自动弹出，必须先真实关掉（否则巡逻被顺延）
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(400);
      await clearModals(c, "pre-boss2");
      for (let r = 0; r < 2; r++) {
        await installBossObserver(c);
        await ev(c, `window.__MOYU__.forceBoss('choice')`);
        try {
          await waitFor(c, isOpenJs("boss-choice"), { timeoutMs: 12000, poll: 16, label: "boss open" });
        } catch (e) {
          out.bossFail = { state: await modalState(c), body: await ev(c, `document.body.className`) };
          throw e;
        }
        await sleep(420);
        const ui = await uiMeasure(c);
        const opts = ui.bossOpts || [];
        const pick = opts[1] || opts[0];
        if (r === 0) await shotPanel(c, `${DIR}D01-boss-choice-390.png`, "boss-choice", "老板-选择（答对轮）");
        await clickAt(c, pick.x + pick.w / 2, pick.y + pick.h / 2, `真实点击正确选项(${pick.text})`);
        await waitFor(c, `!!document.querySelector("#boss-opts .boss-result")`, { timeoutMs: 2500, poll: 8 });
        await shotPanel(c, `${DIR}D0${2 + r}-boss-result-390.png`, "boss-choice", `老板-结算（答对 +90，第${r + 1}轮）`);
        const resultUi = await uiMeasure(c);
        await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 4000, poll: 10 });
        const obs = await readBossObserver(c);
        out.bossCorrect.push({ round: r + 1, pickedLabel: pick.text, picked: obs.picked, resultText: obs.resultText, visibleMs: obs.visibleMs, settleMs: obs.settleMs,
          optionRects: opts.map((o) => ({ choice: o.choice, text: o.text, x: o.x, y: o.y, w: o.w, h: o.h })),
          resultUi: { bossResult: resultUi.bossResult, panelButtons: resultUi.panelButtons } });
        log(`老板答对 ${r + 1}：${obs.resultText} 可见 ${obs.visibleMs}ms`);
        await sleep(400);
      }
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
console.log("\n=== SUPP DONE ===", "shots:", shots.length, "input:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));