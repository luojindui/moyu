// 第四轮体验复审（v1.0.8）主流程：全程真实输入（Input.dispatchMouseEvent / mouseWheel），
// 每个场景截图前断言 6 模态全 hidden；三视口；本轮 3 项修复量测 + 首购前后逐帧布局采样。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickAt, clickSelector, rectOf, hitTest,
  modalState, clearModals, shotScene, shotPanel, shotInstant,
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
const ONLINE = "https://luojindui.github.io/moyu/";

const evd = {
  startedAt: new Date().toISOString(), url: PAGE, onlineUrl: ONLINE,
  version: {}, viewports: {}, questBand: {}, taps: {}, firstBuy: {}, grant: {},
  cards: {}, upgrades: [], panels: {}, decor: {}, boss: {}, latency: {}, floatText: {},
  errors: [], prod: {}, cleanScene: {},
};
const save = () => writeFileSync(`${DIR}evidence.json`, JSON.stringify({ ...evd, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);
const isOpenJs = (id) => `!document.getElementById("${id}").classList.contains("hidden")`;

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
  log(`  [${tag}] canvas=${JSON.stringify(ui.canvas)} hud.h=${ui.hud && ui.hud.h} shop.h=${ui.shop && ui.shop.h} fabs=${JSON.stringify(ui.fabsGrid)}`);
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

/** 回合制老板：真实点选项 + 结算可见时长（MutationObserver 埋点） */
async function bossRound(c, tag, optIndex, shotChoice, shotResult) {
  await installBossObserver(c);
  await ev(c, `window.__MOYU__.forceBoss('choice')`);
  await waitFor(c, isOpenJs("boss-choice"), { timeoutMs: 12000, poll: 16, label: "boss open" });
  await sleep(420);
  const ui = await uiMeasure(c);
  await shotPanel(c, `${DIR}${shotChoice}`, "boss-choice", `回合制老板-选择(${tag})`);
  const opts = ui.bossOpts || [];
  const pick = opts[Math.min(optIndex, opts.length - 1)] || { x: 0, y: 0, w: 0, h: 0 };
  const rec = await clickAt(c, pick.x + pick.w / 2, pick.y + pick.h / 2, `真实点击老板选项(${tag})`);
  await waitFor(c, `!!document.querySelector("#boss-opts .boss-result")`, { timeoutMs: 2500, poll: 8, label: "boss result" });
  const t0 = Date.now();
  await shotPanel(c, `${DIR}${shotResult}`, "boss-choice", `回合制老板-结算(${tag})`);
  const shotLatency = Date.now() - t0;
  const resultUi = await uiMeasure(c);
  await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 4000, poll: 10, label: "boss hide" });
  const obs = await readBossObserver(c);
  return {
    tag, clickOk: rec.ok, pickedLabel: pick.text, pickRect: { x: pick.x, y: pick.y, w: pick.w, h: pick.h },
    optionRects: opts.map((o) => ({ choice: o.choice, text: o.text, x: o.x, y: o.y, w: o.w, h: o.h })),
    resultText: obs.resultText, picked: obs.picked, visibleMs: obs.visibleMs, settleMs: obs.settleMs,
    shotLatency, resultUi: { bossResult: resultUi.bossResult, panelButtons: resultUi.panelButtons },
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

      /* ============ 0) 任务条浮层（首购前）探针：是否盖住画布 + 是否吞点击 ============ */
      const bp = evd.viewports["v390-boot"].probe;
      const cv = bp.canvas;
      const qv = bp.quest && bp.quest.rect;
      evd.questBand = { quest: bp.quest, questOverlapCanvas: bp.questOverlapCanvas, canvas: cv };
      if (qv && bp.questOverlapCanvas && bp.questOverlapCanvas.h > 1) {
        const ov = bp.questOverlapCanvas;
        const cxIn = ov.x + ov.w / 2, cyIn = ov.y + ov.h / 2;
        const before = (await stateSnapshot(c)).totalClicks;
        const hitIn = await hitTest(c, cxIn, cyIn);
        await clickAt(c, cxIn, cyIn, "真实点击任务条覆盖带（画布顶部）");
        await sleep(160);
        const after = (await stateSnapshot(c)).totalClicks;
        // 同一画布上、任务条下缘以下 12px 的点（对照）
        const cyOut = Math.min(cv.y + cv.h - 6, ov.y + ov.h + 12);
        const cxOut = cxIn;
        const hitOut = await hitTest(c, cxOut, cyOut);
        await clickAt(c, cxOut, cyOut, "真实点击任务条下缘以下的画布");
        await sleep(160);
        const after2 = (await stateSnapshot(c)).totalClicks;
        const pr = await readHooks(c);
        const lastDowns = (pr.downs || []).slice(-2);
        evd.questBand.inBand = { x: +cxIn.toFixed(1), y: +cyIn.toFixed(1), hit: hitIn, clicksDelta: after - before };
        evd.questBand.belowBand = { x: +cxOut.toFixed(1), y: +cyOut.toFixed(1), hit: hitOut, clicksDelta: after2 - after };
        evd.questBand.downTargets = lastDowns.map((d) => ({ target: d.target, x: d.x, y: d.y }));
        log(`任务条覆盖带：命中=${hitIn && hitIn.tag}#${hitIn && hitIn.id} 点击增量=${after - before}；带下画布点击增量=${after2 - after}`);
      }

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
      log(`30 戳完成：${JSON.stringify(evd.taps.stateAfter)} 延迟=${JSON.stringify(evd.taps.latency)}`);
      save();

      /* ============ 2) 今日摸鱼卡：自动开 → 截图 → 真实点「今天先不选」 ============ */
      let cardsOpened = false;
      try {
        await waitFor(c, isOpenJs("cards"), { timeoutMs: 12000, poll: 80, label: "cards auto-open" });
        cardsOpened = true;
      } catch { cardsOpened = false; }
      evd.cards = { autoOpened: cardsOpened };
      if (cardsOpened) {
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

      /* ============ 3) 首购（咖啡续命）前后布局量测：逐帧采样 + 前后探针 ============ */
      const beforeProbe = await layoutProbe(c);
      const beforeUi = await uiMeasure(c);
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
      const recAfterBuy = await recordFrameRetry(c);
      const stateAfterBuy = await stateSnapshot(c);
      const jump = layoutJumpStats(samples);
      await shotScene(c, `${DIR}A04-first-buy-after-390.png`, "首购后");
      evd.firstBuy = {
        click: { x: buyRec.rect && buyRec.rect.cx, y: buyRec.rect && buyRec.rect.cy, hit: buyRec.hit, ok: buyRec.ok },
        clickPerfNow: tClick, samplerFrames: samplerN, jump,
        before: { probe: beforeProbe, ui: { hud: beforeUi.hud, shop: beforeUi.shop, canvas: beforeUi.canvas, fabsGrid: beforeUi.fabsGrid, shopCards: beforeUi.shopCards }, frame: recBeforeBuy.frame },
        after: { probe: afterProbe, ui: { hud: afterUi.hud, shop: afterUi.shop, canvas: afterUi.canvas, fabsGrid: afterUi.fabsGrid, shopCards: afterUi.shopCards }, frame: recAfterBuy.frame },
        stateBefore: stateBeforeBuy, stateAfter: stateAfterBuy,
        levelsAfter: stateAfterBuy.levels,
      };
      log(`首购：${JSON.stringify(jump && jump.net)} jumps=${JSON.stringify(jump && jump.jumpFrames)} worst=${JSON.stringify(jump && jump.worstFrameJump)}`);
      save();

      /* ============ 4) grant 后布局是否二次跳变（任务条消失） ============ */
      const preGrant = await layoutProbe(c);
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(600);
      const postGrant = await layoutProbe(c);
      evd.grant = { pre: preGrant, post: postGrant, questHiddenAfter: postGrant.quest.hidden };
      await shotScene(c, `${DIR}A05-main-granted-390.png`, "grant 后（任务条消失）");
      save();

      /* ============ 5) 再买 2 个升级（真实点击） ============ */
      const beforeLevels = (await stateSnapshot(c)).levels;
      for (const id of ["phone", "water"]) {
        const rec = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="${id}"]`, `真实点击买升级 ${id}`, { settle: 260 });
        const st = await stateSnapshot(c);
        evd.upgrades.push({ id, clickOk: rec.ok, rect: rec.rect, levelBefore: beforeLevels[id] || 0, levelAfter: st.levels[id] || 0, bought: (st.levels[id] || 0) > (beforeLevels[id] || 0) });
        await sleep(100);
      }
      log(`升级：${JSON.stringify(evd.upgrades.map((u) => [u.id, u.bought]))}`);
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

      /* ============ 7) 回合制老板：2 轮真实点击 + 结算可见时长 ============ */
      evd.boss.round1 = await bossRound(c, "r1-opt0", 0, "A12-boss-choice-390.png", "A13-boss-result-390.png");
      log(`老板 r1：选项「${evd.boss.round1.pickedLabel}」结果「${evd.boss.round1.resultText}」可见 ${evd.boss.round1.visibleMs}ms 结算 ${evd.boss.round1.settleMs}ms`);
      await sleep(500);
      evd.boss.round2 = await bossRound(c, "r2-opt2", 2, "A14-boss-choice2-390.png", "A15-boss-result2-390.png");
      log(`老板 r2：选项「${evd.boss.round2.pickedLabel}」结果「${evd.boss.round2.resultText}」可见 ${evd.boss.round2.visibleMs}ms`);
      await sleep(300);
      await clearModals(c, "after-boss");
      await captureViewport(c, "v390-after-boss", "A16-main-after-boss-390.png");
      save();

      /* ============ 8) 375×667 ============ */
      await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
      await sleep(1300);
      await clearModals(c, "375");
      const v375 = await captureViewport(c, "v375", "B01-main-375.png");
      const tBefore375 = await ev(c, `performance.now()`);
      for (let i = 0; i < 3; i++) {
        await clickAt(c, v375.probe.canvas.x + v375.probe.canvas.w * (0.4 + i * 0.1), v375.probe.canvas.y + v375.probe.canvas.h * 0.5, `375戳#${i + 1}`);
        await sleep(120);
      }
      evd.latency.v375 = latencyStats(await readHooks(c), tBefore375);
      save();

      /* ============ 9) 1280×800 ============ */
      await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
      await sleep(1600);
      await clearModals(c, "1280");
      await captureViewport(c, "v1280", "C01-main-1280.png");
      evd.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();

      /* ============ 10) 线上 v1.0.8 对照 ============ */
      const prod = await (async () => {
        const c2 = await openPage(port);
        try {
          await setViewport(c2, { w: 390, h: 844, dsf: 2, mobile: true });
          await goto(c2, ONLINE);
          for (let i = 0; i < 240; i++) {
            const r = await ev(c2, `!!document.getElementById("stage")`);
            if (r === true) break;
            await sleep(80);
          }
          await sleep(1600);
          await installHooks(c2);
          await installRecorder(c2);
          const version = await ev(c2, `fetch("/moyu/updates.json").then(r => r.json()).then(j => ({ version: j.version, date: j.date }))`).catch(() => null);
          const onlineMods = await modalState(c2);
          const clean = await clearModals(c2, "online");
          if (!clean.clean) throw new Error(`线上模态关不掉: ${JSON.stringify(clean.state)}`);
          const ui = await uiMeasure(c2);
          const probe = await layoutProbe(c2);
          const rec = await recordFrame(c2, { ms: 130 });
          await shotScene(c2, `${DIR}E01-online-main-390.png`, "线上主场景");
          return { version, devHookType: await ev(c2, `typeof window.__MOYU__`), onlineMods, ui: { ...ui, probe }, frame: rec.frame, modalsAfterClear: await modalState(c2) };
        } finally { c2.close(); }
      })();
      evd.prod = prod;
      log(`线上：${JSON.stringify(prod.version)} devHook=${prod.devHookType}`);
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
console.log("shots:", shots.length, "shotsWithIssue:", shots.filter((s) => s.attempt > 1).length);
console.log("input kinds:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));