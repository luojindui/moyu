// 摸鱼工位 v1.0.6 第二轮试玩/视觉复审：真实鼠标事件全套流程
// 铁律：所有操作走 Input.dispatchMouseEvent（mouseMoved/mousePressed/mouseReleased），0 次 DOM click()。
// 每张截图前断言 6 个模态（#cards/#team/#journal/#arcade/#welcome/#boss-choice）全 hidden。
import { writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { runChrome, sleep } from "../lib/chrome.mjs";
import * as L from "./lib.mjs";
import * as X from "./extra.mjs";

const BASE = "/Users/p/Desktop/workspace/code/moyu/playtest/play-review-2/";
const SHOT = BASE + "shots/";
mkdirSync(SHOT, { recursive: true });

const ev = L.ev;
const T0 = Date.now();
const evid = {
  startedAt: new Date(T0).toISOString(),
  url: X.DEV,
  version: null,
  shots: [],
  clicks: [],
  states: {},
  timings: { panels: {} },
  boss: {},
  dom: {},
  geometry: {},
  canvas: {},
  latency: {},
  notes: [],
  errors: [],
};

const log = (...a) => console.log("[play]", ...a);
const rel = (f) => String(f).replace(BASE, "shots/");

function mark(name, extra = {}) {
  evid.states[name] = { at: Date.now() - T0, ...extra };
}

async function sceneShot(c, name, label, opts = {}) {
  const f = BASE + name;
  const r = await L.shotClean(c, f, label, opts);
  evid.shots.push({ file: name, kind: "scene", label, modals: r.modalState, toast: r.toast });
  log("scene  ", name);
  return r;
}
async function panelShot(c, name, modal, label) {
  const f = BASE + name;
  const r = await L.shotPanel(c, f, modal, label);
  evid.shots.push({ file: name, kind: "panel", panel: modal, label, modals: r.modalState });
  log("panel  ", name);
  return r;
}

async function logLen(c) {
  return ev(c, `(window.__PR__?.modalLog ?? []).length`);
}
async function waitEntry(c, id, open, since, timeoutMs = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const logArr = await ev(c, `(window.__PR__?.modalLog ?? []).slice(${since})`);
    const e = (logArr ?? []).find((x) => x.id === id && x.open === open);
    if (e) return e;
    await sleep(20);
  }
  return null;
}
async function waitModalOpen(c, id, timeoutMs = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const st = await L.modalState(c);
    if (st[id]) return st;
    await sleep(40);
  }
  return null;
}

/** 真实点击打开面板并量 openMs（页面 perf 时钟：pointerdown → class 变化） */
const PANEL_SELECTORS = ["#cards-skip","#cards-body .card","#arcade-close","#arcade-body .mini-card","#arcade-body button",
  "#team-close","#tab-colleagues","#tab-talents","#tab-decor","#team-body .talent button","#team-body .talent",
  "#journal-close","#journal-claim","#stats-export","#welcome-ok","#boss-opts button","#boss-timer",
  "#shop-cards .shop-card", "#shop-cards .shop-card .shop-next", "#shop-cards .shop-card .shop-cost",
  "#hud-moyu", ".hud-sub", "#quest", "#dom-toast"];
async function grabPanelBoxes(c, id) {
  evid.dom.panelBoxes = evid.dom.panelBoxes ?? {};
  evid.dom.panelBoxes[id] = await X.uiRects(c, PANEL_SELECTORS);
}

async function openPanel(c, id, fabSel, label) {
  const before = await logLen(c);
  const r = await X.clickSelectorTimed(c, fabSel, `打开${label}`);
  evid.clicks.push({ label: `打开${label}`, sel: fabSel, x: +r.rect.cx.toFixed(1), y: +r.rect.cy.toFixed(1), hitOk: r.hitOk });
  const e = await waitEntry(c, id, true, before);
  const openMs = e && r.downAt !== null ? +(e.t - r.downAt).toFixed(1) : null;
  evid.timings.panels[id] = { ...(evid.timings.panels[id] ?? {}), openMs, downAt: r.downAt, openAt: e?.t ?? null };
  await grabPanelBoxes(c, id);
  return { openMs, downAt: r.downAt, openAt: e?.t ?? null };
}
async function closePanel(c, id, closeSel, label) {
  const before = await logLen(c);
  const r = await X.clickSelectorTimed(c, closeSel, `关闭${label}`);
  evid.clicks.push({ label: `关闭${label}`, sel: closeSel, x: +r.rect.cx.toFixed(1), y: +r.rect.cy.toFixed(1), hitOk: r.hitOk });
  const e = await waitEntry(c, id, false, before);
  const closeMs = e && r.downAt !== null ? +(e.t - r.downAt).toFixed(1) : null;
  evid.timings.panels[id] = { ...(evid.timings.panels[id] ?? {}), closeMs, closeAt: e?.t ?? null };
  return { closeMs, downAt: r.downAt, closeAt: e?.t ?? null };
}

/** 画布是否正在显示老板横幅/丢梗（避免污染场景截图） */
async function canvasBannerTexts(c) {
  const { frame } = await X.recordCompleteFrame(c, { ms: 60 });
  if (!frame) return [];
  return frame.filter((o) => o[0] === "t").map((o) => String(o[1]));
}
async function ensureNoBanner(c, label) {
  for (let i = 0; i < 4; i++) {
    const texts = await canvasBannerTexts(c);
    const bad = texts.filter((t) => /老板|巡逻|路过|盯着你|丢梗!/.test(t));
    if (!bad.length) return { clean: true, waited: i };
    log(`  [banner] ${label} 有事件横幅 ${JSON.stringify(bad)}，等 2.5s 重拍`);
    await sleep(2500);
  }
  return { clean: false };
}

async function waitNoFloat(c, timeoutMs = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const t = await X.floatTexts(c);
    if (!Array.isArray(t) || t.length === 0) return true;
    await sleep(80);
  }
  return false;
}
async function pixelReady(c) {
  await X.waitToastGone(c, 3000);
  await waitNoFloat(c, 5000);
  await sleep(700);
}

async function robustShot(c, name, label, opts = {}) {
  await ensureNoBanner(c, label);
  return sceneShot(c, name, label, opts);
}

/* ======================= 主流程 ======================= */
async function main() {
  await runChrome(async ({ port }) => {
    const c = await L.openPage(port);
    // ---------- 390×844 ----------
    await L.setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await L.goto(c, X.DEV);
    await X.waitBoot(c);
    await L.installHooks(c);
    await X.installExtras(c);
    await L.installRecorder(c);
    // 确定性：清掉上次运行残留并关掉自然巡逻/丢梗，全程用 dev 钩子控制
    await L.ev(c, `window.__MOYU__.reset()`);
    await sleep(500);
    evid.version = await L.evSafe(c, `fetch("./updates.json").then(r=>r.json()).then(j=>j.version)`);
    const vp0 = await L.ev(c, `({w: innerWidth, h: innerHeight, dpr: devicePixelRatio})`);
    evid.meta = { vp0, ua: await L.ev(c, `navigator.userAgent`) };
    log("version", evid.version, "vp", JSON.stringify(vp0));

    let s0 = await X.stateFull(c);
    mark("boot", { state: s0 });
    await robustShot(c, "A01-main-newbie-390.png", "390 新手首屏");

    // ---------- ① 真实连戳 30 下 ----------
    const stage = await L.rectOf(c, "#stage");
    const downCount0 = await L.ev(c, `(window.__PR__?.downs?.length ?? 0)`);
    const perfSince = await X.perfNow(c);
    const tapPts = [];
    for (let i = 0; i < 30; i++) {
      const fx = [0.42, 0.5, 0.58][i % 3];
      const fy = [0.55, 0.64, 0.7][i % 3];
      tapPts.push([stage.x + stage.w * fx, stage.y + stage.h * fy]);
    }
    for (const [x, y] of tapPts) {
      const r = await L.clickAt(c, x, y, "戳屏幕");
      evid.clicks.push({ label: "戳屏幕", x: +x.toFixed(1), y: +y.toFixed(1), dispatchMs: r.dispatchMs });
      await sleep(95); // 真人手速：doTap 有 80ms 防作弊间隔
    }
    await sleep(120);
    let s1 = await X.stateFull(c);
    const perf1 = await X.readPerf(c);
    evid.latency.tap30 = {
      downs: (perf1.downs ?? []).length - downCount0,
      frame: X.frameLatency(perf1, perfSince),
      hud: X.hudLatency(perf1, perfSince),
    };
    evid.states.tap30 = { before: s0?.totalClicks, after: s1?.totalClicks, moyu: s1?.moyu };
    log("30 taps:", s0?.totalClicks, "→", s1?.totalClicks, "latency", JSON.stringify(evid.latency.tap30));

    // 再连戳 8 下，立刻截图捕捉飘字（连点合并）
    const floats = await X.floatTexts(c);
    for (let i = 0; i < 8; i++) {
      const [x, y] = [stage.x + stage.w * 0.5, stage.y + stage.h * 0.6];
      await L.clickAt(c, x, y, "戳屏幕(飘字)");
      await sleep(95);
    }
    const floats2 = await X.floatTexts(c);
    await robustShot(c, "A02-main-tap-combo-390.png", "连点飘字", { waitToast: false });
    await X.waitToastGone(c, 2600);
    evid.notes.push({ floatsBefore: floats, floatsAfter: floats2, tapTotal: 38 });

    // ---------- ② 今日摸鱼卡（自动弹出，真实点击「今天先不选」） ----------
    const st = await waitModalOpen(c, "cards", 6000);
    if (!st) throw new Error("今日摸鱼卡未自动弹出");
    evid.timings.panels.cards = { openAt: (await X.perfNow(c)) };
    await panelShot(c, "A03-panel-cards-390.png", "cards", "今日摸鱼卡");
    await grabPanelBoxes(c, "cards");
    const cardSkip = await closePanel(c, "cards", "#cards-skip", "今日摸鱼卡(今天先不选)");
    evid.states.cardsSkipped = await X.stateFull(c);
    log("cards skip closeMs", cardSkip.closeMs, "skipped", evid.states.cardsSkipped?.cards?.skippedDate);

    // ---------- ③ dev 注入 + 真实点击买 3 次升级 ----------
    await L.ev(c, `window.__MOYU__.grant(1e12)`);
    await sleep(400);
    evid.states.afterGrant = await X.stateFull(c);
    const bought = [];
    for (const id of ["coffee", "phone", "water"]) {
      const sel = `#shop-cards .shop-card[data-upgrade="${id}"]`;
      await X.waitToastGone(c, 2400);
      const r = await X.clickSelectorTimed(c, sel, `买升级:${id}`);
      evid.clicks.push({ label: `买升级:${id}`, sel, x: +r.rect.cx.toFixed(1), y: +r.rect.cy.toFixed(1), hitOk: r.hitOk });
      bought.push(id);
      await sleep(220);
    }
    await X.waitToastGone(c, 2600);
    const sUp = await X.stateFull(c);
    evid.states.after3buy = sUp;
    log("levels:", JSON.stringify(sUp?.levels), "bought", bought);
    await robustShot(c, "A04-main-after-3upgrades-390.png", "买完 3 次升级");
    // 无家具对照：纯 canvas（用于"脚是否露出"零干扰像素判定）
    {
      const stND = await L.modalState(c);
      if (L.MODALS.some((id) => stND[id])) throw new Error("无家具对照截图前模态未清理");
      await pixelReady(c);
      evid.canvas["390-nodecor"] = await X.canvasShot(c, BASE + "D00-canvas-390-nodecor.png");
      const { frame: frND } = await X.recordCompleteFrame(c, { ms: 140 });
      evid.geometry["390-nodecor"] = X.rawGeometry(frND);
      evid.geometry["390-nodecor"].canvasRect = await L.rectOf(c, "#stage");
    }

    // ---------- ④ 4 个入口面板：摸鱼站 / 摸鱼小队 / 日报 / 今日卡(已测) ----------
    // 摸鱼站
    await openPanel(c, "arcade", "#btn-arcade", "摸鱼站");
    await panelShot(c, "A05-panel-arcade-390.png", "arcade", "摸鱼站");
    await closePanel(c, "arcade", "#arcade-close", "摸鱼站");

    // 摸鱼小队：同事 → 工位 → 真实点击买齐 8 件家具
    await openPanel(c, "team", "#btn-team", "摸鱼小队");
    await panelShot(c, "A06-panel-team-colleagues-390.png", "team", "摸鱼小队-同事");
    const rTab = await X.clickSelectorTimed(c, "#tab-decor", "切到工位 tab");
    evid.clicks.push({ label: "切到工位 tab", sel: "#tab-decor", x: +rTab.rect.cx.toFixed(1), y: +rTab.rect.cy.toFixed(1), hitOk: rTab.hitOk });
    await sleep(200);
    await panelShot(c, "A07-panel-team-decor-390.png", "team", "摸鱼小队-工位");
    const decors = [
      ["plant", "绿萝"],
      ["lamp", "护眼台灯"],
      ["rug", "毛绒地毯"],
      ["fridge", "迷你冰箱"],
      ["chair", "按摩椅"],
      ["aquarium", "鱼缸"],
      ["projector", "投影仪"],
      ["catbed", "工位猫窝"],
    ];
    const buyLog = [];
    for (const [id, name] of decors) {
      const sel = `#team-body button[data-act="decor"][data-id="${id}"]`;
      const w = await X.wheelIntoView(c, sel, "#team-body", { label: name, maxSteps: 18 });
      if (w.missing) {
        buyLog.push({ id, name, ok: false, reason: "button missing" });
        continue;
      }
      const r = await X.clickSelectorTimed(c, sel, `买家具:${name}`);
      evid.clicks.push({ label: `买家具:${name}`, sel, x: +r.rect.cx.toFixed(1), y: +r.rect.cy.toFixed(1), hitOk: r.hitOk, scroll: w });
      const sNow = await X.stateFull(c);
      buyLog.push({ id, name, ok: (sNow?.decor ?? []).includes(id), decorCount: (sNow?.decor ?? []).length, scroll: w });
      await sleep(160);
      await X.waitToastGone(c, 1200);
    }
    evid.states.afterDecor = await X.stateFull(c);
    evid.decorBuy = buyLog;
    await X.waitToastGone(c, 2600);
    await panelShot(c, "A08-panel-team-decor-all8-390.png", "team", "工位家具 8/8");
    await closePanel(c, "team", "#team-close", "摸鱼小队");
    log("decor:", JSON.stringify(evid.states.afterDecor?.decor));

    // 日报与图鉴
    await openPanel(c, "journal", "#btn-journal", "日报与图鉴");
    await panelShot(c, "A09-panel-journal-390.png", "journal", "日报与图鉴");
    await sleep(350);
    evid.journalAbout = await L.ev(c, `(document.getElementById("about-version")||{}).textContent`);
    await closePanel(c, "journal", "#journal-close", "日报与图鉴");

    await robustShot(c, "A10-main-decorated-390.png", "390 装修后主画面");

    // ---------- DOM 量测：FAB / 角标 / 按钮 / 商店 ----------
    evid.dom["390"] = await X.domMeasure(c);
    log("dom390 fabs:", JSON.stringify(evid.dom["390"].fabList.map((f) => ({ id: f.id, r: f.rect, badges: f.badges.map((b) => ({ t: b.text, cls: b.cls, r: b.rect, ov: b.overflowX })) }))));

    // ---------- ⑤ 回合制老板：真实点击正确选项 ----------
    await L.ev(c, `window.__MOYU__.forceBoss("choice")`);
    const stBoss = await waitModalOpen(c, "boss-choice", 5000);
    if (!stBoss) throw new Error("回合制老板未弹出");
    const logBossIdx = (await logLen(c)) - 1;
    const bossOpenEntry = await waitEntry(c, "boss-choice", true, logBossIdx - 1, 2000);
    const bossOpenAt = bossOpenEntry?.t ?? null;
    evid.boss.tell = await L.ev(c, `document.getElementById("boss-tell").textContent`);
    evid.boss.options = await L.ev(c, `[...document.querySelectorAll("#boss-opts button")].map(b=>({choice:b.dataset.choice,label:b.textContent,rect:(()=>{const r=b.getBoundingClientRect();return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)};})()}))`);
    evid.boss.moyuBeforeClick = (await X.stateFull(c))?.moyu;
    await sleep(330); // 真人反应 + 读线索（约 0.35s）
    await panelShot(c, "A11-panel-boss-choice-390.png", "boss-choice", "回合制老板-选项");
    await grabPanelBoxes(c, "boss-choice");
    // 真实点击正确项（王总 suspicious → 切到工作界面）
    const rBoss = await X.clickSelectorTimed(c, `#boss-opts button[data-choice="switch-screen"]`, "老板-切到工作界面");
    evid.clicks.push({ label: "老板-切到工作界面", sel: `#boss-opts button[data-choice="switch-screen"]`, x: +rBoss.rect.cx.toFixed(1), y: +rBoss.rect.cy.toFixed(1), hitOk: rBoss.hitOk });
    // 结果只显示 260ms：立刻截图
    const fRes = BASE + "A12-panel-boss-result-390.png";
    const stRes = await L.modalState(c);
    if (!stRes["boss-choice"]) throw new Error("老板结果面板已提前关闭");
    await L.screenshot(c, fRes);
    evid.shots.push({ file: "A12-panel-boss-result-390.png", kind: "panel", panel: "boss-choice", label: "老板-结果", modals: stRes });
    evid.boss.resultText = await L.ev(c, `(document.querySelector("#boss-opts .boss-result")||{}).textContent`);
    evid.boss.picked = await L.ev(c, `[...document.querySelectorAll("#boss-opts .picked")].map(b=>b.dataset.choice)`);
    evid.boss.clickDeltaMs = bossOpenAt !== null && rBoss.downAt !== null ? +(rBoss.downAt - bossOpenAt).toFixed(1) : null;
    const bossClose = await waitEntry(c, "boss-choice", false, logBossIdx - 1, 3000);
    evid.boss.windowClickMs = bossOpenAt !== null && bossClose ? +(bossClose.t - bossOpenAt).toFixed(1) : null;
    evid.boss.resultVisibleMs = bossClose && rBoss.downAt !== null ? +(bossClose.t - rBoss.downAt).toFixed(1) : null;
    await sleep(200);
    evid.boss.stateAfter = await X.stateFull(c);
    evid.boss.delta = {
      moyu: +((evid.boss.stateAfter?.moyu ?? 0) - (evid.boss.moyuBeforeClick ?? 0)).toFixed(2),
      surviveStreak: evid.boss.stateAfter?.streak,
    };
    log("boss click:", JSON.stringify(evid.boss.resultText), "deltaMs", evid.boss.clickDeltaMs, "window", evid.boss.windowClickMs);
    await robustShot(c, "A13-main-after-boss-390.png", "老板结算后主画面");

    // ---------- ⑥ 老板 5 秒窗口（不点，自动超时） ----------
    const logIdx2 = await logLen(c);
    await L.ev(c, `window.__MOYU__.forceBoss("choice")`);
    const bOpen2 = await waitEntry(c, "boss-choice", true, logIdx2, 5000);
    if (!bOpen2) throw new Error("第二次老板未弹出");
    await sleep(2300);
    evid.boss.timeoutTimerAt2350 = await L.ev(c, `document.getElementById("boss-timer").innerHTML`);
    await panelShot(c, "A14-panel-boss-timeout-390.png", "boss-choice", "老板超时前");
    const bClose2 = await waitEntry(c, "boss-choice", false, logIdx2, 7000);
    evid.boss.timeoutWindowMs = bOpen2 && bClose2 ? +(bClose2.t - bOpen2.t).toFixed(1) : null;
    evid.boss.timeoutState = await X.stateFull(c);
    await sleep(400);
    await robustShot(c, "A15-main-after-boss-timeout-390.png", "老板超时后主画面");
    log("boss timeout window", evid.boss.timeoutWindowMs);

    // ---------- ⑦ 欢迎回来（真实点击继续摸鱼） ----------
    await L.ev(c, `(window.__MOYU__.saveNow(), window.__MOYU__.rewindSave(3600), 1)`);
    await c.send("Page.reload", { ignoreCache: false });
    await sleep(400);
    await X.waitBoot(c);
    await L.installHooks(c);
    await X.installExtras(c);
    await L.installRecorder(c);
    const stWel = await waitModalOpen(c, "welcome", 8000);
    if (stWel) {
      await panelShot(c, "A16-panel-welcome-390.png", "welcome", "欢迎回来");
      await grabPanelBoxes(c, "welcome");
      const welTxt = await L.ev(c, `({ time: document.getElementById("welcome-time").textContent, gain: document.getElementById("welcome-gain").textContent, rule: document.getElementById("welcome-rule").textContent })`);
      evid.welcome = welTxt;
      const before = await logLen(c);
      const rOk = await X.clickSelectorTimed(c, "#welcome-ok", "继续摸鱼");
      evid.clicks.push({ label: "继续摸鱼", sel: "#welcome-ok", x: +rOk.rect.cx.toFixed(1), y: +rOk.rect.cy.toFixed(1), hitOk: rOk.hitOk });
      const e = await waitEntry(c, "welcome", false, before);
      evid.timings.panels.welcome = { closeMs: e && rOk.downAt !== null ? +(e.t - rOk.downAt).toFixed(1) : null };
    } else {
      evid.notes.push("刷新后没有「欢迎回来」面板");
    }
    await sleep(400);
    evid.states.afterReload = await X.stateFull(c);
    await robustShot(c, "A17-main-after-reload-390.png", "390 刷新后（装修保留）");
    log("after reload decor:", JSON.stringify(evid.states.afterReload?.decor), "levels", JSON.stringify(evid.states.afterReload?.levels));

    // ---------- 像素量测：390（自然 dpr=2 设备像素；全页截图 A10 与 canvas 1:1） ----------
    const st390 = await L.modalState(c);
    if (L.MODALS.some((id) => st390[id])) throw new Error(`像素量测前模态未清理: ${JSON.stringify(st390)}`);
    await pixelReady(c);
    evid.canvas["390"] = await X.canvasShot(c, BASE + "D01-canvas-390.png");
    const { frame: fr390 } = await X.recordCompleteFrame(c, { ms: 140 });
    evid.geometry["390"] = X.rawGeometry(fr390);
    evid.geometry["390"].canvasRect = await L.rectOf(c, "#stage");
    log("geometry390 groundY", evid.geometry["390"]?.groundY, "worker", JSON.stringify(evid.geometry["390"]?.worker), "cooler", JSON.stringify(evid.geometry["390"]?.cooler));

    // ---------- 375×667 ----------
    await L.setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
    await sleep(700);
    await robustShot(c, "B01-main-375.png", "375 主画面（装修后）");
    const stage375 = await L.rectOf(c, "#stage");
    for (let i = 0; i < 5; i++) {
      await L.clickAt(c, stage375.x + stage375.w * 0.5, stage375.y + stage375.h * 0.62, "戳屏幕375");
      await sleep(95);
    }
    evid.states.tap375 = await X.stateFull(c);
    await X.waitToastGone(c, 2600);
    await openPanel(c, "arcade", "#btn-arcade", "摸鱼站375");
    await panelShot(c, "B02-panel-arcade-375.png", "arcade", "摸鱼站-375");
    await closePanel(c, "arcade", "#arcade-close", "摸鱼站375");
    evid.dom["375"] = await X.domMeasure(c);
    await robustShot(c, "B03-main-375-after.png", "375 操作后主画面");
    const st375 = await L.modalState(c);
    if (L.MODALS.some((id) => st375[id])) throw new Error(`375 像素量测前模态未清理`);
    await pixelReady(c);
    evid.canvas["375"] = await X.canvasShot(c, BASE + "D02-canvas-375.png");
    const { frame: fr375 } = await X.recordCompleteFrame(c, { ms: 140 });
    evid.geometry["375"] = X.rawGeometry(fr375);
    evid.geometry["375"].canvasRect = await L.rectOf(c, "#stage");
    log("geometry375 groundY", evid.geometry["375"]?.groundY, "worker", JSON.stringify(evid.geometry["375"]?.worker));

    // ---------- 1280×800 ----------
    await L.setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
    await sleep(800);
    await robustShot(c, "C01-main-1280.png", "1280 主画面（装修后）");
    const stage1280 = await L.rectOf(c, "#stage");
    for (let i = 0; i < 5; i++) {
      await L.clickAt(c, stage1280.x + stage1280.w * 0.5, stage1280.y + stage1280.h * 0.62, "戳屏幕1280");
      await sleep(95);
    }
    evid.states.tap1280 = await X.stateFull(c);
    await X.waitToastGone(c, 2600);
    await openPanel(c, "journal", "#btn-journal", "日报1280");
    await panelShot(c, "C02-panel-journal-1280.png", "journal", "日报与图鉴-1280");
    await closePanel(c, "journal", "#journal-close", "日报1280");
    evid.dom["1280"] = await X.domMeasure(c);
    await robustShot(c, "C03-main-1280-after.png", "1280 操作后主画面");
    const st1280 = await L.modalState(c);
    if (L.MODALS.some((id) => st1280[id])) throw new Error(`1280 像素量测前模态未清理`);
    await pixelReady(c);
    evid.canvas["1280"] = await X.canvasShot(c, BASE + "D03-canvas-1280.png");
    const { frame: fr1280 } = await X.recordCompleteFrame(c, { ms: 140 });
    evid.geometry["1280"] = X.rawGeometry(fr1280);
    evid.geometry["1280"].canvasRect = await L.rectOf(c, "#stage");
    log("geometry1280 groundY", evid.geometry["1280"]?.groundY, "worker", JSON.stringify(evid.geometry["1280"]?.worker));

    // ---------- 线上 v1.0.6 核对 ----------
    await L.setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await c.send("Page.navigate", { url: X.ONLINE });
    for (let i = 0; i < 200; i++) {
      const ok = await L.evSafe(c, `document.readyState === "complete" && !!document.getElementById("stage-wrap") && !!document.querySelector("#shop-cards .shop-card")`);
      if (ok === true) break;
      await sleep(100);
    }
    await sleep(1200);
    evid.online = {
      version: await L.evSafe(c, `fetch("./updates.json").then(r=>r.json()).then(j=>j.version)`),
      hasDevHook: await L.evSafe(c, `!!window.__MOYU__`),
      title: await L.evSafe(c, `document.title`),
    };
    const stOn = await L.modalState(c);
    await L.screenshot(c, BASE + "E01-online-main-390.png");
    evid.shots.push({ file: "E01-online-main-390.png", kind: "scene", label: "线上主画面-390", modals: stOn });
    // 真实点击打开日报，读「关于」版本号
    try {
      const rOn = await X.clickSelectorTimed(c, "#btn-journal", "线上打开日报");
      evid.clicks.push({ label: "线上打开日报", sel: "#btn-journal", x: +rOn.rect.cx.toFixed(1), y: +rOn.rect.cy.toFixed(1), hitOk: rOn.hitOk });
      await sleep(400);
      evid.online.about = await L.evSafe(c, `(document.getElementById("about-version")||{}).textContent`);
      const stOn2 = await L.modalState(c);
      if (stOn2.journal) {
        await L.screenshot(c, BASE + "E02-online-journal-390.png");
        evid.shots.push({ file: "E02-online-journal-390.png", kind: "panel", panel: "journal", label: "线上日报-版本", modals: stOn2 });
      }
      await X.clickSelectorTimed(c, "#journal-close", "线上关日报");
      await sleep(300);
    } catch (e) {
      evid.notes.push({ onlineJournal: String(e).slice(0, 200) });
    }
    log("online:", JSON.stringify(evid.online));

    // ---------- 收尾 ----------
    evid.perf = {
      downs: (await X.readPerf(c)).downs.length,
    };
    evid.inputLog = L.inputLog;
    evid.clickCount = L.inputLog.filter((r) => r.kind === "click").length;
    evid.wheelCount = L.inputLog.filter((r) => r.kind === "wheel").length;
    const kinds = {};
    for (const r of L.inputLog) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
    evid.inputKinds = kinds;
    evid.durationMs = Date.now() - T0;
    log("输入统计:", JSON.stringify(kinds), "耗时", evid.durationMs, "ms");
  }, { timeoutMs: 600_000 });
}

try {
  await main();
} catch (e) {
  evid.errors.push(String(e?.stack ?? e).slice(0, 2000));
  console.error("[FATAL]", e);
} finally {
  evid.durationMs = Date.now() - T0;
  writeFileSync(BASE + "evidence.json", JSON.stringify(evid, null, 2));
  let residue = "unknown";
  try {
    residue = execSync(`ps -axo command | grep "[c]hrome-probe" | wc -l`).toString().trim();
  } catch {
    /* ignore */
  }
  writeFileSync(BASE + "chrome-residue.txt", `chrome-probe 残留进程数: ${residue}\n`);
  console.log("[DONE] 截图", evid.shots.length, "张；真实点击", evid.clickCount, "次；滚轮", evid.wheelCount, "次；错误", evid.errors.length, "；chrome 残留", residue);
}