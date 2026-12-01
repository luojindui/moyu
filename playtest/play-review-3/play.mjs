// 第三轮体验复审（v1.0.7）主流程：全程真实输入（Input.dispatchMouseEvent / mouseWheel），
// 截图前断言 6 模态全 hidden；三视口；7 项修复量测素材 + 手感埋点。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickAt, clickSelector, wheelAt, rectOf, hitTest,
  modalState, modalOpen, clearModals, shotScene, shotPanel, shotInstant,
  installHooks, readHooks, latencyStats, lastModalDelta,
  installRecorder, recordFrame, uiMeasure, stateSnapshot,
  installBossObserver, readBossObserver,
  shots, inputLog, toastState,
} from "./lib.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const ONLINE = "https://luojindui.github.io/moyu/";

const evd = {
  startedAt: new Date().toISOString(), url: PAGE, onlineUrl: ONLINE,
  version: {}, viewports: {}, taps: {}, cards: {}, upgrades: [], panels: {}, decor: {},
  boss: {}, latency: {}, floatText: {}, bossObserver: {}, errors: [], prod: {}, shots: [],
};
const save = () => writeFileSync(`${DIR}evidence.json`, JSON.stringify({ ...evd, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);

const isOpenJs = (id) => `!document.getElementById("${id}").classList.contains("hidden")`;

async function boot(c) {
  await installHooks(c);
  await installRecorder(c);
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

async function captureViewport(c, tag, shotFile, { extraUi = {} } = {}) {
  const ui = await uiMeasure(c);
  const rec = await recordFrameRetry(c);
  const shot = await shotScene(c, `${DIR}${shotFile}`, tag);
  evd.viewports[tag] = { ui: { ...ui, ...extraUi }, frame: rec.frame, frames: rec.frames, shot };
  save();
  log(`  [${tag}] canvas=${JSON.stringify(ui.canvas)} shop.h=${ui.shop && ui.shop.h} fabsGrid=${JSON.stringify(ui.fabsGrid)}`);
  return { ui, frame: rec.frame };
}

/* ------------------------- 面板开关量测 ------------------------- */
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
  return { closeMs: delta && delta.sinceDown, clickOk: rec.ok, downTarget: delta && delta.downTarget };
}

/** 真实滚轮滚动容器直到目标元素完整可见（不用 scrollIntoView 代替真实滚动） */
async function wheelUntilVisible(c, sel, containerSel, label) {
  for (let i = 0; i < 20; i++) {
    const box = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !cont) return null;
      const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      const fully = a.y >= b.y + 1 && a.y + a.height <= b.y + b.height - 1 && a.width > 1;
      return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, fully, elY: a.y, contBottom: b.y + b.height }; })()`);
    if (!box) return -1;
    if (box.fully) return i;
    await wheelAt(c, box.cx, box.cy, 0, 240, `${label}-wheel${i + 1}`, { settle: 130 });
  }
  return -1;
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
        appVersion: await ev(c, `(() => { const el = document.getElementById("about-version"); return el ? el.textContent : null; })()`),
        devHook: await ev(c, `typeof window.__MOYU__`),
      };
      evd.viewportActual = await ev(c, `({ iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio })`);
      log(`版本 ${JSON.stringify(evd.version)} 视口 ${JSON.stringify(evd.viewportActual)}`);

      await clearModals(c, "boot");
      await sleep(300);
      await captureViewport(c, "v390-boot", "A00-main-boot-390.png");

      /* ============ 1) 真实戳 30 下（无 grant，HUD 每下都会变，可测点击→HUD 延迟） ============ */
      const ui0 = await uiMeasure(c);
      const cv = ui0.canvas;
      log(`canvas=${JSON.stringify(cv)}`);
      const positions = [];
      for (let i = 0; i < 30; i++) {
        const frac = [0.38, 0.5, 0.62, 0.46, 0.54][i % 5];
        const x = cv.x + cv.w * frac;
        const y = cv.y + cv.h * (0.42 + 0.06 * ((i % 4) - 1.5));
        positions.push({ x: +x.toFixed(1), y: +y.toFixed(1) });
      }
      const tBeforeTaps = await ev(c, `performance.now()`);
      await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
      const tapRecs = [];
      for (let i = 0; i < 30; i++) {
        const hit = await hitTest(c, positions[i].x, positions[i].y);
        if (i < 3) log(`  tap#${i + 1} 命中=${hit && hit.tag}#${hit && hit.id}`);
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
        stateAfter: await stateSnapshot(c),
        latency: latencyStats(pr, tBeforeTaps),
        dispatchAvgMs: +(tapRecs.reduce((s, r) => s + r.dispatchMs, 0) / tapRecs.length).toFixed(2),
      };
      // 飘字：从真实帧绘制调用里取 font / 颜色 / 文本
      const textOps = (opsDuringTaps || []).filter((o) => o[0] === "t" && /^[+×]/.test(o[1]));
      const strokeOps = (opsDuringTaps || []).filter((o) => o[0] === "s" && /^[+×]/.test(o[1]));
      evd.floatText = {
        fxNow: await ev(c, `window.__MOYU__.fxTexts()`),
        samples: textOps.slice(0, 6).map((o) => ({ text: o[1], x: o[2], y: o[3], color: o[4], font: o[5], alpha: o[6] })),
        strokeSamples: strokeOps.slice(0, 4).map((o) => ({ text: o[1], color: o[4], font: o[5] })),
        tapCountInFrameBatch: new Set(textOps.map((o) => o[1])).size,
      };
      log(`点击延迟 ${JSON.stringify(evd.taps.latency)} 飘字样本=${JSON.stringify(evd.floatText.samples.slice(0, 2))}`);
      save();

      /* ============ 今日摸鱼卡：自动弹出 → 真实点击「今天先不选」 ============ */
      let cardsOpened = false;
      try {
        await waitFor(c, isOpenJs("cards"), { timeoutMs: 9000, poll: 80, label: "cards auto-open" });
        cardsOpened = true;
      } catch { cardsOpened = false; }
      evd.cards = { autoOpened: cardsOpened };
      if (cardsOpened) {
        await sleep(150);
        await shotPanel(c, `${DIR}A01-cards-390.png`, "cards", "今日摸鱼卡");
        evd.cards.ui = await uiMeasure(c);
        const closeRec = await clickSelector(c, "#cards-skip", "真实点「今天先不选」");
        await waitFor(c, `document.getElementById("cards").classList.contains("hidden")`, { timeoutMs: 3000, poll: 10 });
        const pr2 = await readHooks(c);
        evd.cards = {
          ...evd.cards,
          closeMs: lastModalDelta(pr2, "cards", false),
          stateAfter: await stateSnapshot(c),
          center: closeRec.rect,
          hitOk: closeRec.ok,
        };
        log(`  摸鱼卡自动弹出 → 真实关闭 ${JSON.stringify(evd.cards.closeMs)}`);
      }

      // 飘字瞬时截图（真实点击后立刻截）
      await shotInstant(c, `${DIR}A02-float-text-390.png`, "飘字", async () => {
        await clickAt(c, cv.x + cv.w * 0.5, cv.y + cv.h * 0.45, "戳一下看飘字");
      });

      /* ============ 2) grant 后真实点击买 3 次升级 ============ */
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(400);
      const beforeLevels = (await stateSnapshot(c)).levels;
      for (const id of ["coffee", "phone", "water"]) {
        const rec = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="${id}"]`, `真实点击买升级 ${id}`, { settle: 260 });
        const st = await stateSnapshot(c);
        evd.upgrades.push({ id, clickOk: rec.ok, rect: rec.rect, price: rec.hit && rec.hit.rect, levelBefore: beforeLevels[id] || 0, levelAfter: st.levels[id] || 0, bought: (st.levels[id] || 0) > (beforeLevels[id] || 0) });
        await sleep(80);
      }
      evd.shopCardsAfterUpgrades = (await uiMeasure(c)).shopCards;
      log(`升级：${JSON.stringify(evd.upgrades.map((u) => [u.id, u.bought]))}`);

      /* ============ 3) 真实开/关面板：日报 → 摸鱼站 → 小队（含买齐 8 件家具） ============ */
      // 日报
      evd.panels.journalOpen = await measureOpen(c, "#btn-journal", "journal", "真实打开摸鱼日报", "A03-journal-390.png");
      evd.version.aboutVersion = await ev(c, `document.getElementById("about-version").textContent`);
      evd.versionJ = { version: evd.version.aboutVersion };
      evd.panels.journalClose = await measureClose(c, "#journal-close", "journal", "真实关闭摸鱼日报");
      // 摸鱼站
      evd.panels.arcadeOpen = await measureOpen(c, "#btn-arcade", "arcade", "真实打开摸鱼站", "A04-arcade-390.png");
      evd.panels.arcadeClose = await measureClose(c, "#arcade-close", "arcade", "真实关闭摸鱼站");
      // 小队（同事）
      evd.panels.teamOpen = await measureOpen(c, "#btn-team", "team", "真实打开摸鱼小队", "A05-team-colleagues-390.png");
      // 工位页
      const tabRec = await clickSelector(c, "#tab-decor", "真实切到工位页", { settle: 350 });
      evd.panels.tabDecor = { ok: tabRec.ok, rect: tabRec.rect };
      const uiDecorBefore = await uiMeasure(c);
      await shotPanel(c, `${DIR}A06-team-decor-before-390.png`, "team", "工位家具未买");
      evd.decor.before = { owned: (await stateSnapshot(c)).decor, ui: uiDecorBefore };
      // 真实点击买齐 8 件家具（每件先真实滚轮滚到可见）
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
      await shotPanel(c, `${DIR}A07-team-decor-all8-390.png`, "team", "工位家具买齐 8 件");
      const pr3 = await readHooks(c);
      evd.panels.teamClose = await measureClose(c, "#team-close", "team", "真实关闭摸鱼小队");
      // 校验 onboarding 结束（角标显形）
      evd.onboardingAfterDecor = await ev(c, `document.body.classList.contains("onboarding")`);
      await sleep(600);
      evd.afterBuy = await stateSnapshot(c);
      save();

      /* ============ 4) 装饰后主场景 + 量测（7 项修复） ============ */
      await clearModals(c, "after-buy");
      await captureViewport(c, "v390", "A08-main-decorated-390.png");

      /* ============ 5) 回合制老板：真实点选项 + 结算可见时长 ============ */
      await installBossObserver(c);
      await ev(c, `window.__MOYU__.forceBoss('choice')`);
      await waitFor(c, isOpenJs("boss-choice"), { timeoutMs: 10000, poll: 16, label: "boss open" });
      await sleep(400);
      const bossUi = await uiMeasure(c);
      evd.boss.openUi = bossUi;
      await shotPanel(c, `${DIR}A09-boss-choice-390.png`, "boss-choice", "回合制老板-选择");
      const opts = bossUi.bossOpts;
      const pick = opts[0] || { x: 0, y: 0, w: 0, h: 0 };
      const optClick = await clickAt(c, pick.x + pick.w / 2, pick.y + pick.h / 2, "真实点击回合制老板选项");
      // 结果出现后立刻截图（850ms 窗口内）
      await waitFor(c, `!!document.querySelector("#boss-opts .boss-result")`, { timeoutMs: 2500, poll: 8, label: "boss result" });
      const tShot0 = Date.now();
      await shotPanel(c, `${DIR}A10-boss-result-390.png`, "boss-choice", "回合制老板-结算（850ms 内抓拍）");
      const shotLatency = Date.now() - tShot0;
      // 等面板收起，读量测
      await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 3000, poll: 10, label: "boss hide" });
      const bossObs = await readBossObserver(c);
      evd.bossObserver = bossObs;
      evd.boss = {
        ...evd.boss,
        optionClicked: pick,
        clickOk: optClick.ok,
        resultScreenshotLatencyMs: shotLatency,
        resultText: bossObs.resultText,
        picked: bossObs.picked,
        pickedLabel: bossObs.pickedLabel,
        visibleMs: bossObs.visibleMs,
        settleMs: bossObs.settleMs,
        optionRects: bossObs.optRects,
      };
      log(`老板：选项 ${JSON.stringify(evd.boss.pickedLabel)} 结果「${bossObs.resultText}」可见 ${bossObs.visibleMs}ms 结算响应 ${bossObs.settleMs}ms`);
      await sleep(300);
      await clearModals(c, "after-boss");
      await shotScene(c, `${DIR}A11-main-after-boss-390.png`, "老板后主场景");
      evd.boss.stateAfter = await stateSnapshot(c);
      save();

      /* ============ 6) 375×667 ============ */
      await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
      await sleep(1200);
      await clearModals(c, "375");
      const v375 = await captureViewport(c, "v375", "B01-main-375.png");
      // 375 手感：真实戳 3 下
      const pr375a = await readHooks(c);
      const downCount375 = pr375a.downs.length;
      const tBefore375 = await ev(c, `performance.now()`);
      for (let i = 0; i < 3; i++) {
        await clickAt(c, v375.ui.canvas.x + v375.ui.canvas.w * (0.4 + i * 0.1), v375.ui.canvas.y + v375.ui.canvas.h * 0.45, `375戳#${i + 1}`);
        await sleep(120);
      }
      const pr375b = await readHooks(c);
      evd.latency.v375 = latencyStats(pr375b, tBefore375);
      evd.taps.v375 = { downsAdded: pr375b.downs.length - downCount375 };
      save();

      /* ============ 7) 1280×800 ============ */
      await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
      await sleep(1500);
      await clearModals(c, "1280");
      await captureViewport(c, "v1280", "C01-main-1280.png");
      evd.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();

      /* ============ 8) 线上 v1.0.7 轻量对照（版本 + FAB 网格几何 + 生产接口剥离） ============ */
      const prod = await (async () => {
        const c2 = await openPage(port);
        try {
          await setViewport(c2, { w: 390, h: 844, dsf: 2, mobile: true });
          await goto(c2, ONLINE);
          for (let i = 0; i < 200; i++) {
            const r = await ev(c2, `!!document.getElementById("stage")`);
            if (r === true) break;
            await sleep(80);
          }
          await sleep(1200);
          await installHooks(c2);
          await installRecorder(c2);
          const version = await ev(c2, `fetch("/moyu/updates.json").then(r => r.json()).then(j => ({ version: j.version, date: j.date }))`).catch(() => null);
          const onlineMods = await modalState(c2);
          if (onlineMods.cards) {
            await clickSelector(c2, "#cards-skip", "线上关摸鱼卡", { settle: 250 });
          }
          const onlineClean = await clearModals(c2, "online");
          if (!onlineClean.clean) throw new Error(`线上模态关不掉: ${JSON.stringify(onlineClean.state)}`);
          const ui = await uiMeasure(c2);
          const rec = await recordFrame(c2, { ms: 130 });
          await shotScene(c2, `${DIR}E01-online-main-390.png`, "线上主场景");
          return {
            version, devHookType: await ev(c2, `typeof window.__MOYU__`),
            ui: { canvas: ui.canvas, app: ui.app, shop: ui.shop, fabs: ui.fabs, fabsGrid: ui.fabsGrid },
            frame: rec.frame, onlineModsAfterClear: await modalState(c2),
          };
        } finally {
          c2.close();
        }
      })();
      evd.prod = prod;
      log(`线上：${JSON.stringify(prod.version)} devHook=${prod.devHookType} fabsGrid=${JSON.stringify(prod.ui && prod.ui.fabsGrid)}`);
      save();
    } finally {
      c.close();
    }
  }, { timeoutMs: 300_000 });
}

await runMain();
evd.finishedAt = new Date().toISOString();
save();
console.log("\n=== DONE ===");
console.log("shots:", shots.length);
console.log("input kinds:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));