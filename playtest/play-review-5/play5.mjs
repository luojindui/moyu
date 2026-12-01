// 第五轮验收（v1.0.9）主流程：全程真实输入（Input.dispatchMouseEvent / mouseWheel），
// 每个场景截图前断言 6 模态全 hidden；390×844 全流程；本轮 4 项修复量测 + 首购前后逐帧布局采样。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickAt, clickSelector, hitTest, modalState, clearModals, shotScene, shotPanel, shotInstant,
  installHooks, readHooks, latencyStats, lastModalDelta,
  installRecorder, recordFrame, uiMeasure, stateSnapshot,
  installBossObserver, readBossObserver,
  shots, inputLog, toastState,
} from "./lib.mjs";
import {
  layoutProbe, installLayoutSampler, startLayoutSampler, stopLayoutSampler,
  readLayoutSampler, layoutJumpStats, wheelUntilVisible,
} from "./lib4.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";

const evd = {
  startedAt: new Date().toISOString(), url: PAGE,
  version: {}, viewports: {}, questBand: {}, taps: {}, firstBuy: {}, grant: {},
  cards: {}, upgrades: [], panels: {}, decor: {}, boss: {}, latency: {}, floatText: {},
  errors: [], cleanScene: {},
};
const save = () => writeFileSync(`${DIR}evidence.json`, JSON.stringify({ ...evd, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);
const isOpenJs = (id) => `!document.getElementById("${id}").classList.contains("hidden")`;

/* 卡片逐子元素探针：.shop-next 固定两行高是否真的生效 */
const CHILD_JS = `(() => {
  const card = document.querySelector('#shop-cards .shop-card[data-upgrade="coffee"]');
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2),
      lh: cs.lineHeight, fs: cs.fontSize, pos: cs.position, disp: cs.display, minH: cs.minHeight }; };
  const cards = [...document.querySelectorAll('#shop-cards .shop-card')].map((el) => {
    const b = el.getBoundingClientRect();
    const nx = el.querySelector('.shop-next');
    const lv = el.querySelector('.shop-level');
    return { id: el.dataset.upgrade, h: +b.height.toFixed(2), nextText: nx.textContent, nextH: +nx.getBoundingClientRect().height.toFixed(2),
      nextMinH: getComputedStyle(nx).minHeight, nextLh: getComputedStyle(nx).lineHeight, nextFs: getComputedStyle(nx).fontSize,
      levelText: lv.textContent, levelPos: getComputedStyle(lv).position, levelH: +lv.getBoundingClientRect().height.toFixed(2),
      valueText: (el.querySelector('.shop-value') || {}).textContent || "", valueH: +((el.querySelector('.shop-value') || {getBoundingClientRect:()=>{return {height:0}}}).getBoundingClientRect().height).toFixed(2),
      remainText: (el.querySelector('.shop-remain') || {}).textContent || "" };
  });
  return {
    card: R(card), cardH: card.getBoundingClientRect().height,
    children: [...card.children].map((el) => ({ cls: String(el.className), text: (el.textContent || '').slice(0, 44), ...R(el) })),
    level: R(card.querySelector('.shop-level')),
    shopH: document.getElementById('shop').getBoundingClientRect().height,
    canvasH: document.getElementById('stage').getBoundingClientRect().height,
    hudH: document.getElementById('hud').getBoundingClientRect().height,
    fabsY: document.getElementById('fabs').getBoundingClientRect().y,
    cards,
    shopNext: (() => { const el = card.querySelector('.shop-next'); const b = el.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(el).lineHeight || '16.25');
      return { text: el.textContent, h: +b.height.toFixed(2), lh, numLines: +(b.height / lh).toFixed(2), minH: getComputedStyle(el).minHeight }; })(),
  };
})()`;

const BOSS_CSS_JS = `(() => {
  const box = document.querySelector('#boss-choice .boss-box');
  const root = document.getElementById('boss-choice');
  if (!box) return { error: 'no boss box' };
  const R = (el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2),
      background: cs.backgroundColor, opacity: cs.opacity, zIndex: cs.zIndex, borderColor: cs.borderColor }; };
  const tell = document.getElementById('boss-tell');
  const opts = [...document.querySelectorAll('#boss-opts button')].map((b) => {
    const q = b.getBoundingClientRect();
    return { choice: b.dataset.choice, label: b.textContent.trim(), cls: String(b.className),
      x: +q.x.toFixed(2), y: +q.y.toFixed(2), w: +q.width.toFixed(2), h: +q.height.toFixed(2) }; });
  const result = document.querySelector('#boss-opts .boss-result');
  const fabs = document.getElementById('fabs').getBoundingClientRect();
  return { box: R(box), root: R(root), tell: tell ? tell.textContent : null, opts,
    result: result ? { text: result.textContent, color: getComputedStyle(result).color, ...R(result) } : null,
    fabs: { x: +fabs.x.toFixed(2), y: +fabs.y.toFixed(2), w: +fabs.width.toFixed(2), h: +fabs.height.toFixed(2) },
    shopHVar: getComputedStyle(document.documentElement).getPropertyValue('--shop-h').trim() };
})()`;

async function boot(c) {
  await installHooks(c);
  await installRecorder(c);
  await installLayoutSampler(c);
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 20000, label: "__MOYU__" });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 25000, label: "sprites" });
  await sleep(500);
}

async function recordFrameRetry(c, tries = 12) {
  for (let i = 0; i < tries; i++) {
    const rec = await recordFrame(c, { ms: 120 });
    if (rec && rec.frame && rec.frame.length > 40) return rec;
    await sleep(90);
  }
  return { frames: 0, frame: [] };
}

/** 等场景"干净"：无丢梗气球/无老板（从绘制帧里检测） */
async function captureClean(c) {
  for (let i = 0; i < 10; i++) {
    const rec = await recordFrameRetry(c);
    const texts = (rec.frame || []).filter((o) => o[0] === "t" || o[0] === "s").map((o) => o[1]);
    const dirty = texts.some((t) => /丢梗|戳它|老板|巡逻/.test(String(t)));
    if (!dirty) return rec;
    await sleep(900);
  }
  return await recordFrameRetry(c);
}

async function captureViewport(c, tag, shotFile, { extraUi = {} } = {}) {
  const ui = await uiMeasure(c);
  const probe = await layoutProbe(c);
  const rec = await captureClean(c);
  const shot = await shotScene(c, `${DIR}${shotFile}`, tag);
  evd.viewports[tag] = { ui: { ...ui, ...extraUi }, probe, frame: rec.frame, frames: rec.frames, shot };
  save();
  log(`  [${tag}] canvas=${JSON.stringify(ui.canvas && { h: ui.canvas.h, y: ui.canvas.y })} hud.h=${ui.hud && ui.hud.h} shop.h=${ui.shop && ui.shop.h} fabs=${JSON.stringify(ui.fabsGrid)}`);
  return { ui, probe, frame: rec.frame };
}

async function measureOpen(c, fabSel, id, label, shotFile) {
  const t0 = Date.now();
  const rec = await clickSelector(c, fabSel, label);
  await waitFor(c, isOpenJs(id), { timeoutMs: 4000, poll: 10, label: `${id} open` });
  const tOpen = Date.now() - t0;
  const pr = await readHooks(c);
  const delta = lastModalDelta(pr, id, true);
  const ui = await uiMeasure(c);
  const shot = await shotPanel(c, `${DIR}${shotFile}`, id, label);
  return { openMs: delta && delta.sinceDown, wallOpenMs: tOpen, clickOk: rec.ok, downTarget: delta && delta.downTarget, ui, shot };
}

async function measureClose(c, closeSel, id, label) {
  const rec = await clickSelector(c, closeSel, label);
  await waitFor(c, `document.getElementById("${id}").classList.contains("hidden")`, { timeoutMs: 4000, poll: 10, label: `${id} close` });
  const pr = await readHooks(c);
  const delta = lastModalDelta(pr, id, false);
  return { closeMs: delta && delta.sinceDown, clickOk: rec.ok, downTarget: delta && delta.downTarget, rect: rec.rect };
}

/** 任务条浮层：真实点 5 下（覆盖带内）+ 1 下（带下画布），验证 pointer-events:none */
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
      const cr = await clickAt(c, x, y, `任务条覆盖带点击#${i + 1}(${tag})`);
      await sleep(140);
      const after = (await stateSnapshot(c)).totalClicks;
      taps.push({ x: +x.toFixed(1), y: +y.toFixed(1), hit: hit && { tag: hit.tag, id: hit.id, cls: hit.cls, pe: hit.pe }, delta: after - before, dispatchMs: cr.dispatchMs });
    }
    const outX = ov.x + ov.w / 2;
    const outY = Math.min(p.canvas.y + p.canvas.h - 8, ov.y + ov.h + 14);
    const beforeOut = (await stateSnapshot(c)).totalClicks;
    const hitOut = await hitTest(c, outX, outY);
    await clickAt(c, outX, outY, `任务条下方画布(${tag})`);
    await sleep(140);
    const afterOut = (await stateSnapshot(c)).totalClicks;
    res.inBand = { taps, totalDelta: taps.reduce((s, t) => s + t.delta, 0), hitCount: taps.filter((t) => t.delta === 1).length };
    res.belowBand = { x: +outX.toFixed(1), y: +outY.toFixed(1), hit: hitOut && { tag: hitOut.tag, id: hitOut.id }, delta: afterOut - beforeOut };
    res.pctOfCanvas = +((ov.area / (p.canvas.w * p.canvas.h)) * 100).toFixed(2);
  }
  if (shotFile) res.shot = await shotScene(c, `${DIR}${shotFile}`, `任务条浮层(${tag})`);
  return res;
}

/** 回合制老板：读观察线索 → 推断对错 → 真实点选项 + 结算可见时长 + 面板不透明度探针 */
const TELL_CORRECT = [
  { key: "脚步声又快又重", idx: 0, name: "hasty/立刻装忙" },
  { key: "盯着别人的屏幕", idx: 1, name: "suspicious/切到工作界面" },
  { key: "边走边看手机", idx: 2, name: "forgetful/继续摸鱼" },
];

async function bossRound(c, tag, { wantCorrect = true, shotChoice, shotResult }) {
  await installBossObserver(c);
  await ev(c, `window.__MOYU__.forceBoss('choice')`);
  await waitFor(c, isOpenJs("boss-choice"), { timeoutMs: 12000, poll: 16, label: "boss open" });
  await sleep(420);
  const ui = await uiMeasure(c);
  await shotPanel(c, `${DIR}${shotChoice}`, "boss-choice", `回合制老板-选择(${tag})`);
  const cssBefore = await ev(c, BOSS_CSS_JS);
  const tell = (cssBefore && cssBefore.tell) || "";
  const mapped = TELL_CORRECT.find((t) => tell.includes(t.key));
  const correctIdx = mapped ? mapped.idx : 0;
  const pickIdx = wantCorrect ? correctIdx : (correctIdx === 0 ? 1 : 0);
  const opts = ui.bossOpts || [];
  const pick = opts[Math.min(pickIdx, opts.length - 1)] || { x: 0, y: 0, w: 0, h: 0 };
  const rec = await clickAt(c, pick.x + pick.w / 2, pick.y + pick.h / 2, `真实点击老板选项(${tag})`);
  await waitFor(c, `!!document.querySelector("#boss-opts .boss-result")`, { timeoutMs: 2500, poll: 8, label: "boss result" });
  const t0 = Date.now();
  const cssAfter = await ev(c, BOSS_CSS_JS);
  await shotPanel(c, `${DIR}${shotResult}`, "boss-choice", `回合制老板-结算(${tag})`);
  const shotLatency = Date.now() - t0;
  const resultUi = await uiMeasure(c);
  await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 4000, poll: 10, label: "boss hide" });
  const obs = await readBossObserver(c);
  return {
    tag, clickOk: rec.ok, pickedLabel: pick.text, pickIdx, correctIdx, mapped: mapped ? mapped.name : null, tell,
    pickRect: { x: pick.x, y: pick.y, w: pick.w, h: pick.h },
    optionRects: opts.map((o) => ({ choice: o.choice, text: o.text, x: o.x, y: o.y, w: o.w, h: o.h })),
    resultText: obs.resultText, picked: obs.picked, visibleMs: obs.visibleMs, settleMs: obs.settleMs,
    shotLatency, cssBefore, cssAfter,
    resultUi: { bossResult: resultUi.bossResult, panelButtons: resultUi.panelButtons },
    stateAfter: await stateSnapshot(c),
  };
}

async function runMain() {
  await runChrome(async ({ port }) => {
    const c = await openPage(port);
    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE);
      await boot(c);
      evd.version = {
        viaFetch: await ev(c, `fetch("/updates.json").then(r => r.json()).then(j => ({ version: j.version, date: j.date }))`),
        devHook: await ev(c, `typeof window.__MOYU__`),
      };
      evd.viewportActual = await ev(c, `({ iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio })`);
      log(`版本 ${JSON.stringify(evd.version)} 视口 ${JSON.stringify(evd.viewportActual)}`);

      await clearModals(c, "boot");
      await sleep(300);
      await captureViewport(c, "v390-boot", "A00-main-boot-390.png");
      evd.boot = { probe: evd.viewports["v390-boot"].probe, state: await stateSnapshot(c) };

      /* ============ 0) 任务条浮层（首购前）：pointer-events:none → 顶部 5 击是否全部计分 ============ */
      evd.questBand = await questBandProbe5(c, "390", null);
      log(`任务条覆盖带：${JSON.stringify({ pe: evd.questBand.pointerEvents, taps: evd.questBand.inBand && evd.questBand.inBand.taps.map((t) => t.delta), below: evd.questBand.belowBand && evd.questBand.belowBand.delta })}`);
      save();

      /* ============ 1) 真实戳 30 下 ============ */
      const ui0 = await uiMeasure(c);
      const cvs = ui0.canvas;
      const positions = [];
      for (let i = 0; i < 30; i++) {
        const frac = [0.38, 0.5, 0.62, 0.46, 0.54][i % 5];
        const x = cvs.x + cvs.w * frac;
        const y = cvs.y + cvs.h * (0.5 + 0.05 * ((i % 4) - 1.5));
        positions.push({ x: +x.toFixed(1), y: +y.toFixed(1) });
      }
      const tBeforeTaps = await ev(c, `performance.now()`);
      await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
      const tapRecs = [];
      for (let i = 0; i < 30; i++) {
        const hit = await hitTest(c, positions[i].x, positions[i].y);
        const rec = await clickAt(c, positions[i].x, positions[i].y, `戳屏幕#${i + 1}`, { settle: 0 });
        rec.hit = hit;
        tapRecs.push(rec);
        await sleep(108);
      }
      await ev(c, `(window.__REC__ = false, 1)`);
      const opsDuringTaps = await ev(c, `window.__DC__`);
      const pr = await readHooks(c);
      evd.taps = {
        count: 30, positions, allOnCanvas: tapRecs.every((r) => r.hit && r.hit.tag === "CANVAS"),
        stateAfter: await stateSnapshot(c), latency: latencyStats(pr, tBeforeTaps),
        dispatchAvgMs: +(tapRecs.reduce((s, r) => s + r.dispatchMs, 0) / tapRecs.length).toFixed(2),
      };
      const textOps = (opsDuringTaps || []).filter((o) => o[0] === "t" && /^[+×]/.test(o[1]));
      const strokeOps = (opsDuringTaps || []).filter((o) => o[0] === "s" && /^[+×]/.test(o[1]));
      evd.floatText = {
        samples: textOps.slice(0, 6).map((o) => ({ text: o[1], x: o[2], y: o[3], color: o[4], font: o[5], alpha: o[6] })),
        strokeSamples: strokeOps.slice(0, 4).map((o) => ({ text: o[1], color: o[4], font: o[5] })),
      };
      log(`30 戳完成：${JSON.stringify(evd.taps.stateAfter)} 延迟=${JSON.stringify(evd.taps.latency)} 命中率=${tapRecs.filter((r) => r.hit && r.hit.tag === "CANVAS").length}/30`);
      save();

      /* ============ 2) 今日摸鱼卡：自动开 → 截图 → 真实点「今天先不选」 ============ */
      let cardsOpened = false;
      try {
        await waitFor(c, isOpenJs("cards"), { timeoutMs: 12000, poll: 80, label: "cards auto-open" });
        cardsOpened = true;
      } catch { cardsOpened = false; }
      evd.cards = { autoOpened: cardsOpened };
      if (cardsOpened) {
        const tAuto = Date.now();
        await sleep(1400); // 面板 1.2s 防误触期
        await shotPanel(c, `${DIR}A01-cards-390.png`, "cards", "今日摸鱼卡");
        evd.cards.ui = await uiMeasure(c);
        const closeRec = await clickSelector(c, "#cards-skip", "真实点「今天先不选」");
        await waitFor(c, `document.getElementById("cards").classList.contains("hidden")`, { timeoutMs: 3000, poll: 10 });
        const pr2 = await readHooks(c);
        evd.cards = { ...evd.cards, closeMs: lastModalDelta(pr2, "cards", false), stateAfter: await stateSnapshot(c), rect: closeRec.rect, hitOk: closeRec.ok };
        log(`摸鱼卡自动弹出 → 真实关闭 ${JSON.stringify(evd.cards.closeMs)}`);
      }
      await shotInstant(c, `${DIR}A02-float-text-390.png`, "飘字", async () => {
        await clickAt(c, cvs.x + cvs.w * 0.5, cvs.y + cvs.h * 0.45, "戳一下看飘字");
      });

      /* ============ 3) 首购（自然攒钱，未 grant）前后布局量测：逐帧采样 + 前后探针 ============ */
      const beforeProbe = await layoutProbe(c);
      const beforeUi = await uiMeasure(c);
      const beforeChild = await ev(c, CHILD_JS);
      const recBeforeBuy = await recordFrameRetry(c);
      await shotScene(c, `${DIR}A03-first-buy-before-390.png`, "首购前");
      const stateBeforeBuy = await stateSnapshot(c);
      await startLayoutSampler(c);
      const buyRec = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="coffee"]`, "真实点击首购：咖啡续命", { settle: 0, scrollIntoView: false });
      const tClick = await ev(c, `performance.now()`);
      await sleep(1700);
      const samplerN = await stopLayoutSampler(c);
      const samples = await readLayoutSampler(c);
      const afterProbe = await layoutProbe(c);
      const afterUi = await uiMeasure(c);
      const afterChild = await ev(c, CHILD_JS);
      const recAfterBuy = await recordFrameRetry(c);
      const stateAfterBuy = await stateSnapshot(c);
      const jump = layoutJumpStats(samples);
      await shotScene(c, `${DIR}A04-first-buy-after-390.png`, "首购后");
      evd.firstBuy = {
        click: { x: buyRec.rect && buyRec.rect.cx, y: buyRec.rect && buyRec.rect.cy, hit: buyRec.hit, ok: buyRec.ok },
        clickPerfNow: tClick, samplerFrames: samplerN, jump,
        before: { probe: beforeProbe, ui: { hud: beforeUi.hud, shop: beforeUi.shop, canvas: beforeUi.canvas, fabsGrid: beforeUi.fabsGrid, shopCards: beforeUi.shopCards }, child: beforeChild, frame: recBeforeBuy.frame },
        after: { probe: afterProbe, ui: { hud: afterUi.hud, shop: afterUi.shop, canvas: afterUi.canvas, fabsGrid: afterUi.fabsGrid, shopCards: afterUi.shopCards }, child: afterChild, frame: recAfterBuy.frame },
        stateBefore: stateBeforeBuy, stateAfter: stateAfterBuy,
        levelsAfter: stateAfterBuy.levels,
      };
      log(`首购：canvas ${beforeProbe.canvas.h}→${afterProbe.canvas.h}；shop ${beforeProbe.shop.h}→${afterProbe.shop.h}；card ${beforeChild.cardH}→${afterChild.cardH}；coffeeNext ${JSON.stringify([beforeChild.shopNext, afterChild.shopNext])}`);
      log(`首购逐帧：${JSON.stringify(jump && jump.net)} jumps=${JSON.stringify(jump && jump.jumpFrames)} worst=${JSON.stringify(jump && jump.worstFrameJump)}`);
      save();

      /* ============ 4) grant 后布局是否二次跳变（任务条消失） ============ */
      const preGrant = await layoutProbe(c);
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(600);
      const postGrant = await layoutProbe(c);
      evd.grant = { pre: preGrant, post: postGrant, questHiddenAfter: postGrant.quest.hidden };
      await shotScene(c, `${DIR}A05-main-granted-390.png`, "grant 后（任务条消失）");
      save();

      /* ============ 5) 再买 2 个升级（真实点击）→ 后续购买是否还跳 ============ */
      for (const id of ["phone", "water"]) {
        const lb = await layoutProbe(c);
        await startLayoutSampler(c);
        const rec = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="${id}"]`, `真实点击买升级 ${id}`, { settle: 0 });
        await sleep(1400);
        await stopLayoutSampler(c);
        const samples2 = await readLayoutSampler(c);
        const la = await layoutProbe(c);
        const j = layoutJumpStats(samples2);
        const st = await stateSnapshot(c);
        evd.upgrades.push({ id, clickOk: rec.ok, rect: rec.rect, bought: (st.levels[id] || 0) > 0,
          layout: { beforeCanvas: lb.canvas.h, afterCanvas: la.canvas.h, beforeShop: lb.shop.h, afterShop: la.shop.h,
            beforeCardH: lb.cards[0] && lb.cards[0].h, afterCardH: la.cards[0] && la.cards[0].h, jumpFrames: j && j.jumpFrames, frames: j && j.frames } });
        await sleep(100);
      }
      log(`后续购买布局：${JSON.stringify(evd.upgrades.map((u) => [u.id, u.layout.beforeCanvas, u.layout.afterCanvas, u.layout.jumpFrames]))}`);
      save();

      /* ============ 6) 真实开/关面板：日报 → 摸鱼站 → 小队（工位买齐 8 件家具） ============ */
      evd.panels.journalOpen = await measureOpen(c, "#btn-journal", "journal", "真实打开摸鱼日报", "A06-journal-390.png");
      evd.version.aboutVersion = await ev(c, `(document.getElementById("about-version") || {}).textContent || null`);
      evd.panels.journalClose = await measureClose(c, "#journal-close", "journal", "真实关闭摸鱼日报");

      evd.panels.arcadeOpen = await measureOpen(c, "#btn-arcade", "arcade", "真实打开摸鱼站", "A07-arcade-390.png");
      evd.panels.arcadeClose = await measureClose(c, "#arcade-close", "arcade", "真实关闭摸鱼站");

      evd.panels.teamOpen = await measureOpen(c, "#btn-team", "team", "真实打开摸鱼小队", "A08-team-colleagues-390.png");
      const tabRec = await clickSelector(c, "#tab-decor", "真实切到工位页", { settle: 350 });
      evd.panels.tabDecor = { ok: tabRec.ok, rect: tabRec.rect };
      await shotPanel(c, `${DIR}A09-team-decor-before-390.png`, "team", "工位家具未买");
      evd.decor.before = { owned: (await stateSnapshot(c)).decor, ui: await uiMeasure(c) };
      const buyOrder = ["plant", "lamp", "rug", "fridge", "chair", "aquarium", "projector", "catbed"];
      const bought = [];
      for (const id of buyOrder) {
        const sel = `#team-body button[data-act="decor"][data-id="${id}"]`;
        const wheels = await wheelUntilVisible(c, sel, "#team-body", `买家具 ${id}`);
        const rec = await clickSelector(c, sel, `真实点击买家具 ${id}`, { settle: 240, scrollIntoView: false });
        const st = await stateSnapshot(c);
        bought.push({ id, wheels, clickOk: rec.ok, owned: st.decor.includes(id), decorCount: st.decor.length, rect: rec.rect });
        if (!st.decor.includes(id)) log(`  [warn] 家具 ${id} 未买到`);
        await sleep(120);
      }
      evd.decor.bought = bought;
      evd.decor.afterOwned = (await stateSnapshot(c)).decor;
      evd.decor.uiAfter = await uiMeasure(c);
      await shotPanel(c, `${DIR}A10-team-decor-all8-390.png`, "team", "工位家具买齐 8 件");
      evd.panels.teamClose = await measureClose(c, "#team-close", "team", "真实关闭摸鱼小队");
      evd.onboardingAfterDecor = await ev(c, `document.body.classList.contains("onboarding")`);
      await sleep(600);
      await clearModals(c, "after-decor");
      await captureViewport(c, "v390", "A11-main-decorated-390.png");
      save();

      /* ============ 7) 回合制老板：2 轮真实点击（先故意点错、再点对）+ 结算可见时长 + 面板不透明 ============ */
      evd.boss.round1 = await bossRound(c, "r1-wrong", { wantCorrect: false, shotChoice: "A12-boss-choice-390.png", shotResult: "A13-boss-result-390.png" });
      log(`老板 r1：正确应为「${evd.boss.round1.correctIdx}/${evd.boss.round1.mapped}」实际点「${evd.boss.round1.pickedLabel}」结果「${evd.boss.round1.resultText}」可见 ${evd.boss.round1.visibleMs}ms`);
      await sleep(500);
      evd.boss.round2 = await bossRound(c, "r2-correct", { wantCorrect: true, shotChoice: "A14-boss-choice2-390.png", shotResult: "A15-boss-result2-390.png" });
      log(`老板 r2：正确「${evd.boss.round2.correctIdx}/${evd.boss.round2.mapped}」实际点「${evd.boss.round2.pickedLabel}」结果「${evd.boss.round2.resultText}」可见 ${evd.boss.round2.visibleMs}ms`);
      await sleep(300);
      await clearModals(c, "after-boss");
      await captureViewport(c, "v390-after-boss", "A16-main-after-boss-390.png");
      save();

      evd.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();
    } finally {
      c.close();
    }
  }, { timeoutMs: 420_000 });
}

await runMain();
evd.finishedAt = new Date().toISOString();
save();
console.log("\n=== DONE ===");
console.log("shots:", shots.length, "retakes:", shots.filter((s) => s.attempt > 1).length);
console.log("input kinds:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));