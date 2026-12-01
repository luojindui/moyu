// v1.0.7 修复复验：全程真实输入（Input.dispatchMouseEvent），截图前断言 6 模态全 hidden。
// 只测本轮 7 项 + 6 项已验收项不回归；不做完整玩法流程（那部分在 play-review/ 已跑过）。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, evSafe, waitFor, sleep,
  clickSelector, clearModals, shotClean, shotPanel,
  installHooks, installRecorder, recordFrame, analyzeFrame, uiMeasure,
  stateSnapshot, inputLog,
} from "./lib.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const evd = { startedAt: new Date().toISOString(), url: PAGE, version: {}, decor: {}, ui: {}, geo: {}, ops: {}, boss: {}, errors: [] };
const save = () => writeFileSync(`${DIR}evidence.json`, JSON.stringify({ ...evd, inputLog }, null, 1));
const log = (...a) => console.log(...a);
const isOpen = (sel) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const b = el.getBoundingClientRect(); return !el.classList.contains("hidden") && getComputedStyle(el).display !== "none" && b.height > 1; })()`;

async function boot(c) {
  await installHooks(c);
  await installRecorder(c);
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 15000 });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 20000, label: "sprites" });
  await sleep(400);
}

/** 面板内真实滚轮滚动到可见，再真实点击 */
async function scrollAndClick(c, sel, containerSel, label) {
  const exists = await ev(c, `!!document.querySelector(${JSON.stringify(sel)})`);
  if (!exists) return null;
  for (let i = 0; i < 14; i++) {
    const box = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !cont) return null; const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      return { cx: b.x, cy: b.y, cw: b.width, ch: b.height, fully: a.y >= b.y - 1 && a.y + a.height <= b.y + b.height + 1 && a.width > 1 }; })()`);
    if (!box) return null;
    if (box.fully) {
      const rec = await clickSelector(c, sel, label, { settle: 0 });
      rec.scrolls = i;
      return rec;
    }
    const wx = Math.min(box.cx + box.cw / 2, 380);
    const wy = box.cy + box.ch / 2;
    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: wx, y: wy, button: "none", buttons: 0, pointerType: "mouse" });
    await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: wx, y: wy, deltaX: 0, deltaY: 260, button: "none", buttons: 0, pointerType: "mouse" });
    inputLog.push({ seq: inputLog.length + 1, kind: "wheel", x: wx, y: wy, label: `${label}-scroll#${i + 1}`, t: Date.now(), deltaX: 0, deltaY: 260 });
    await sleep(140);
  }
  return clickSelector(c, sel, label, { settle: 0, requireHit: false });
}

async function recordFrameRetry(c, tries = 8) {
  for (let i = 0; i < tries; i++) {
    const rec = await recordFrame(c, { ms: 120 });
    if (rec && rec.frame && rec.frame.length > 40) return rec;
    await sleep(80);
  }
  return { frames: [], frame: [] };
}

async function capture(c, tag, shotName, dsf = 2) {
  const ui = await uiMeasure(c);
  const rec = await recordFrameRetry(c);
  const geo = analyzeFrame(rec.frame, { ...ui.canvas, dsf });
  evd.ui[tag] = ui;
  evd.geo[tag] = geo;
  evd.ops[tag] = { canvas: ui.canvas, frame: rec.frame };
  await shotClean(c, `${DIR}${shotName}`, tag);
  return { ui, geo };
}

await runChrome(
  async ({ port }) => {
    const c = await openPage(port);
    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE);
      await boot(c);
      await clearModals(c, "boot");
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(400);

      // ===== 真实点击买 3 次升级（让商店高度与 v1.0.6 基线一致：390/1280=174.5、375=158）=====
      const upgrades = [];
      for (const id of ["coffee", "phone", "water"]) {
        const rec = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="${id}"]`, `买升级 ${id}`, { settle: 300 });
        upgrades.push({ id, hitOk: rec.ok });
        await sleep(60);
      }
      evd.upgrades = upgrades;

      // ===== 真实点击买齐 8 件家具（让 onboarding 结束、角标显形）=====
      await clickSelector(c, "#btn-team", "打开摸鱼小队", { settle: 0 });
      await waitFor(c, isOpen("#team"), { timeoutMs: 4000, label: "team open" });
      await clickSelector(c, "#tab-decor", "切到工位页", { settle: 420 });
      const bought = [];
      for (const id of ["plant", "lamp", "rug", "fridge", "chair", "aquarium", "projector", "catbed"]) {
        const sel = `#team-body button[data-act="decor"][data-id="${id}"]`;
        const res = await scrollAndClick(c, sel, "#team-body", `买家具 ${id}`);
        await sleep(220);
        const st = await stateSnapshot(c);
        bought.push({ id, ok: st.decor.includes(id), hitOk: res ? res.ok : false });
        log(`  家具 ${id}: owned=${st.decor.includes(id)}`);
      }
      evd.decor = { bought, owned: (await stateSnapshot(c)).decor };
      await clickSelector(c, "#team-close", "关闭摸鱼小队", { settle: 220 });
      await waitFor(c, `document.getElementById("team").classList.contains("hidden")`, { timeoutMs: 3000 });
      await sleep(500);
      await clearModals(c, "after-buy");
      await capture(c, "v390", "A01-fix-390-decorated.png");
      log(`390 量测完成 fabs=${JSON.stringify(evd.ui.v390.fabs.map((f) => [f.id, f.x, f.y, f.w, f.h]))}`);

      // ===== 375 =====
      await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
      await sleep(1000);
      await clearModals(c, "375");
      await shotClean(c, `${DIR}B00-fix-375-top.png`, "375 顶部"); // 占位确保干净
      await capture(c, "v375", "B01-fix-375.png");
      log(`375 量测完成 canvas=${JSON.stringify(evd.ui.v375.canvas)}`);

      // ===== 1280 =====
      await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
      await sleep(1100);
      await clearModals(c, "1280");
      await capture(c, "v1280", "C01-fix-1280.png");
      log(`1280 量测完成 canvas=${JSON.stringify(evd.ui.v1280.canvas)}`);

      // ===== 老板结果可见时长（MutationObserver 页面内实测）=====
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await sleep(1000);
      await clearModals(c, "boss");
      await ev(c, `(() => {
        window.__BR__ = { addedAt: 0, hiddenAt: 0 };
        const opts = document.getElementById("boss-opts");
        new MutationObserver(() => {
          if (!window.__BR__.addedAt && opts.querySelector(".boss-result")) window.__BR__.addedAt = performance.now();
        }).observe(opts, { childList: true, subtree: true });
        const root = document.getElementById("boss-choice");
        new MutationObserver(() => {
          if (root.classList.contains("hidden") && window.__BR__.addedAt && !window.__BR__.hiddenAt) window.__BR__.hiddenAt = performance.now();
        }).observe(root, { attributes: true, attributeFilter: ["class"] });
        return 1;
      })()`);
      const beforeBoss = await stateSnapshot(c);
      await ev(c, `window.__MOYU__.forceBoss('choice')`);
      await waitFor(c, isOpen("#boss-choice"), { timeoutMs: 8000, label: "boss open", poll: 16 });
      await sleep(350);
      const bossInfo = await ev(c, `({ tell: document.getElementById("boss-tell").textContent,
        opts: [...document.querySelectorAll("#boss-opts button")].map(b => ({ choice: b.dataset.choice, label: b.textContent,
          rect: (() => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })() })),
        box: (() => { const r = document.querySelector("#boss-choice .boss-box").getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })() })`);
      await shotPanel(c, `${DIR}A02-fix-boss-choice.png`, "boss-choice", "老板弹层");
      const pickRec = await clickSelector(c, `#boss-opts button[data-choice="switch-screen"]`, "老板选「切到工作界面」", { settle: 0 });
      await sleep(120);
      await shotPanel(c, `${DIR}A03-fix-boss-result.png`, "boss-choice", "老板结果");
      const resultText = await evSafe(c, `document.querySelector("#boss-opts .boss-result")?.textContent ?? null`);
      await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 5000, label: "boss hide" });
      const br = await ev(c, `window.__BR__`);
      const afterBoss = await stateSnapshot(c);
      evd.boss = {
        tell: bossInfo.tell, box: bossInfo.box, options: bossInfo.opts,
        picked: pickRec.ok ? "switch-screen" : "FAIL", resultText,
        visibleMs: +((br.hiddenAt - br.addedAt) || 0).toFixed(1),
        moyuDelta: +(afterBoss.moyu - beforeBoss.moyu).toFixed(2),
      };
      log(`老板结果可见 ${evd.boss.visibleMs}ms；文本「${resultText}」`);

      // ===== dsf=1：便签像素量测 =====
      await setViewport(c, { w: 390, h: 844, dsf: 1, mobile: true });
      await sleep(1000);
      await clearModals(c, "dsf1");
      const ui1 = await uiMeasure(c);
      const rec1 = await recordFrameRetry(c);
      evd.ui.v390dsf1 = ui1;
      evd.ops.v390dsf1 = { canvas: ui1.canvas, frame: rec1.frame };
      evd.geo.v390dsf1 = analyzeFrame(rec1.frame, { ...ui1.canvas, dsf: 1 });
      await shotClean(c, `${DIR}D01-fix-390-dsf1.png`, "390 dsf1");

      // ===== 版本号（真实点击日报）=====
      await clickSelector(c, "#btn-journal", "打开日报", { settle: 0 });
      await waitFor(c, isOpen("#journal"), { timeoutMs: 4000, label: "journal open" });
      evd.version.aboutVersion = await evSafe(c, `document.getElementById("about-version")?.textContent ?? ""`);
      await shotPanel(c, `${DIR}A04-fix-journal.png`, "journal", "日报");
      await clickSelector(c, "#journal-close", "关闭日报", { settle: 220 });
      await waitFor(c, `document.getElementById("journal").classList.contains("hidden")`, { timeoutMs: 3000 });

      evd.errors.push(...(c.errors || []));
      log(JSON.stringify({ boss: evd.boss, version: evd.version, decor: evd.decor, errors: evd.errors }, null, 1));
    } finally {
      save();
      try { c.close(); } catch { /* ignore */ }
    }
  },
  { timeoutMs: 240_000 },
);