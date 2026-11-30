// 补拍：卡片弹窗 / 干净桌面 / 老板 / 面板 / 动画 / 像素分析
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, waitFor, sleep, shot, tap, jsClick, rectOf, sceneInfo, ev } from "./lib/cdp.mjs";

const PAGE_URL = "http://127.0.0.1:5173/";
const DIR = new URL("./", import.meta.url).pathname;
const RAW = `${DIR}raw/`;
const DEF_PIXEL = `${RAW}pixel-dsf1-390.png`;

const INSTALL_RECORDER = `(() => {
  if (window.__DC_INSTALLED__) return "already";
  window.__DC_INSTALLED__ = true;
  window.__DC__ = [];
  window.__REC__ = false;
  const P = CanvasRenderingContext2D.prototype;
  const fr = P.fillRect;
  P.fillRect = function (x, y, w, h) {
    if (window.__REC__) window.__DC__.push(["r", x, y, w, h, String(this.fillStyle)]);
    return fr.call(this, x, y, w, h);
  };
  const di = P.drawImage;
  P.drawImage = function (...a) {
    if (window.__REC__) {
      const img = a[0];
      const name = (img && (img.currentSrc || img.src)) ? String(img.currentSrc || img.src).split("/").pop() : "?";
      window.__DC__.push(["i", ...a.slice(1), name]);
    }
    return di.apply(this, a);
  };
  const ar = P.arc;
  P.arc = function (x, y, r, s, e, ccw) {
    if (window.__REC__) window.__DC__.push(["a", x, y, r, String(this.fillStyle), String(this.strokeStyle)]);
    return ar.call(this, x, y, r, s, e, ccw);
  };
  const ft = P.fillText;
  P.fillText = function (t, x, y) {
    if (window.__REC__) window.__DC__.push(["t", String(t), x, y, String(this.fillStyle), this.font]);
    return ft.apply(this, arguments);
  };
  return "installed";
})()`;

function splitFrames(dc) {
  const starts = [];
  for (let i = 0; i < dc.length; i++) {
    const op = dc[i];
    if (op[0] === "r" && op[1] === 0 && op[2] === 0 && op[5] === "#3a3f5c") starts.push(i);
  }
  const frames = [];
  for (let k = 0; k < starts.length; k++) frames.push(dc.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : dc.length));
  return frames;
}

async function recordFrames(c, file, ms = 220) {
  await ev(c, INSTALL_RECORDER);
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(ms);
  await ev(c, `(window.__REC__ = false, 1)`);
  const frames = splitFrames(await ev(c, `window.__DC__`));
  writeFileSync(file, JSON.stringify(frames, null, 1));
  return frames;
}

const UI_SNAP = `(() => {
  const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
  const cs = (sel, p) => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[p] : null; };
  const vis = (sel) => { const el = document.querySelector(sel); if (!el) return false; const st = getComputedStyle(el); return !el.classList.contains("hidden") && st.display !== "none" && st.visibility !== "hidden"; };
  const btns = {};
  for (const id of ["btn-arcade","btn-team","btn-mute","btn-journal"]) {
    const el = document.getElementById(id); const b = el.getBoundingClientRect();
    btns[id] = { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), radius:getComputedStyle(el).borderRadius, fontSize:getComputedStyle(el).fontSize };
  }
  const cardInfo = (el) => {
    const pick = (q) => el.querySelector(q); const clip = (n) => n.scrollWidth > n.clientWidth + 1;
    const b = el.getBoundingClientRect();
    return { w: Math.round(b.width), h: Math.round(b.height), name: pick(".shop-name").textContent, nameClip: clip(pick(".shop-name")),
      next: pick(".shop-next").textContent, nextClip: clip(pick(".shop-next")), nextH: Math.round(pick(".shop-next").getBoundingClientRect().height),
      value: pick(".shop-value").textContent, cost: pick(".shop-cost").textContent,
      remain: pick(".shop-remain").textContent, remainClip: clip(pick(".shop-remain")),
      fontSizes: { name: getComputedStyle(pick(".shop-name")).fontSize, next: getComputedStyle(pick(".shop-next")).fontSize, remain: getComputedStyle(pick(".shop-remain")).fontSize, cost: getComputedStyle(pick(".shop-cost")).fontSize },
      affordable: el.classList.contains("affordable") };
  };
  const cards = [...document.querySelectorAll(".shop-card")].map(cardInfo);
  return {
    viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
    hud: r("#hud"), quest: r("#quest"), questVisible: vis("#quest"), stage: r("#stage-wrap"), shop: r("#shop"),
    hudSub: r(".hud-sub"), hudSubText: document.querySelector(".hud-sub").innerText,
    hudMoyuText: document.querySelector(".hud-moyu").textContent,
    buttons: btns,
    shopScroll: (() => { const el = document.getElementById("shop-cards"); return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, visibleCards: +(el.clientWidth / 140).toFixed(2) }; })(),
    cards,
    onboardingClass: document.body.classList.contains("onboarding"),
    toastVisible: (() => { const t = document.getElementById("dom-toast"); return !!t && t.classList.contains("show"); })(),
    toastRect: (() => { const t = document.getElementById("dom-toast"); if (!t || !t.classList.contains("show")) return null; const b = t.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; })(),
    panels: { journal: vis("#journal"), team: vis("#team"), cards: vis("#cards"), arcade: vis("#arcade"), bossChoice: vis("#boss-choice"), welcome: vis("#welcome") },
    colors: {
      hudBg: cs("#hud","backgroundColor"), hudMain: cs(".hud-moyu","color"), hudSub: cs(".hud-sub","color"),
      shopBg: cs("#shop","backgroundColor"), cardBg: cs(".shop-card","backgroundColor"),
      cardName: cs(".shop-name","color"), cardNext: cs(".shop-next","color"), cardRemain: cs(".shop-remain","color"),
      cardCost: cs(".shop-cost","color"), cardFlavor: cs(".shop-flavor","color"),
      hudCard: cs("#hud-card","color"), hudCombo: cs("#hud-combo","color"),
      stageCursor: cs("#stage","cursor"), toastBg: cs("#dom-toast","backgroundColor"), toastFont: cs("#dom-toast","fontSize"),
    },
    decor: window.__MOYU__?.state?.decor, moyu: window.__MOYU__?.state?.moyu, fps: window.__MOYU__?.fps,
    frames: window.__MOYU__?.frames,
  };
})()`;

await runChrome(
  async ({ port }) => {
    const c = await openPage(port);
    const report = {};
    const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await goto(c, PAGE_URL);
    await waitFor(c, `!!window.__MOYU__`, { label: "__MOYU__" });
    await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0","worker-1","worker-2","worker-3"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { label: "sprites" });
    await sleep(1500);

    // ===== 卡片弹窗（戳 8 下 → 停手 800ms 后自动弹出） =====
    for (let i = 0; i < 8; i++) { await tap(c, 195, 320); await sleep(120); }
    await waitFor(c, `!document.getElementById("cards").classList.contains("hidden")`, { timeoutMs: 5000, label: "cards modal" });
    await sleep(450);
    report.cardsModal = { rect: await rectOf(c, "#cards .cards-panel"), cardCount: await ev(c, `document.querySelectorAll("#cards .card").length`) };
    await shot(c, `${DIR}08-cards-390.png`);
    log("卡片弹窗已抓");
    await jsClick(c, "#cards-skip");
    await sleep(500);

    // ===== 注资 + 买齐 8 件家具 =====
    await ev(c, `window.__MOYU__.grant(3e9)`);
    await sleep(200);
    await jsClick(c, "#btn-team");
    await sleep(400);
    await jsClick(c, "#tab-decor");
    await sleep(500);
    for (const id of ["plant", "lamp", "rug", "fridge", "chair", "aquarium", "projector", "catbed"]) {
      const r = await ev(c, `(() => { const b = document.querySelector('button[data-act="decor"][data-id="${id}"]'); if (!b) return "missing"; if (b.disabled) return "disabled"; b.click(); return "clicked"; })()`);
      log(`buy ${id}: ${r}`);
      await sleep(240);
    }
    await sleep(500);
    await jsClick(c, "#team-close");
    await sleep(2200);
    report.decor390 = { scene: await sceneInfo(c), ui: await ev(c, UI_SNAP), decor: await ev(c, `window.__MOYU__.state.decor`) };
    log(`装修完成 decor=${report.decor390.decor.length} canvas=${JSON.stringify(report.decor390.scene.canvas)} scale=${report.decor390.scene.scale}`);
    // 重拍干净装修 390（覆盖第一次跑的 03）
    await shot(c, `${DIR}03-decor-390.png`);
    await ev(c, INSTALL_RECORDER);
    report.decor390.frames = (await recordFrames(c, `${RAW}drawcalls-decor-390.json`, 260)).length;

    // 商店放大（装修态）
    {
      const shop = await rectOf(c, "#shop");
      await shot(c, `${DIR}09-shop-zoom-390.png`, { x: shop.x, y: shop.y - 4, width: shop.w, height: shop.h + 4, scale: 2 });
    }

    // ===== 桌面 1280×800（无弹窗）=====
    await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
    await sleep(1400);
    await ev(c, INSTALL_RECORDER);
    report.decor1280 = { scene: await sceneInfo(c), ui: await ev(c, UI_SNAP) };
    report.decor1280.frames = (await recordFrames(c, `${RAW}drawcalls-decor-1280.json`, 300)).length;
    await shot(c, `${DIR}04-decor-1280.png`);
    log(`1280 完成 帧数 ${report.decor1280.frames} canvas=${JSON.stringify(report.decor1280.scene.canvas)} scale=${report.decor1280.scene.scale}`);

    // ===== 回 390：连击 =====
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await sleep(900);
    for (const [x, y] of [[195, 300], [185, 320], [205, 310], [195, 330], [190, 300], [200, 320], [195, 340], [185, 310], [205, 330], [195, 320], [190, 330], [200, 300]]) {
      await tap(c, x, y);
      await sleep(105);
    }
    report.combo = { fxTexts: await ev(c, `window.__MOYU__.fxTexts()`), state: await ev(c, `(() => { const s = window.__MOYU__.state; return { totalClicks: s.totalClicks }; })()`) };
    await shot(c, `${DIR}05-combo-390.png`);
    log(`连击完成 fx=${report.combo.fxTexts.length} clicks=${report.combo.state.totalClicks}`);

    // ===== 回合制老板 =====
    await sleep(500);
    await ev(c, `window.__MOYU__.forceBoss('choice')`);
    await waitFor(c, `!document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 8000, label: "boss choice" });
    await sleep(400);
    report.boss = { rect: await rectOf(c, "#boss-choice .boss-box"), tell: await ev(c, `document.getElementById("boss-tell").textContent`), opts: await ev(c, `[...document.querySelectorAll("#boss-opts button")].map(b=>b.textContent)`), banner: await ev(c, `(() => { const s = window.__MOYU__.state; return { surviveStreak: s.surviveStreak }; })()`) };
    await shot(c, `${DIR}06-boss-choice-390.png`);
    log("老板弹层已抓");
    await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 20000, label: "boss end" });
    await sleep(700);

    // ===== 日报 / 小队 =====
    await jsClick(c, "#btn-journal");
    await sleep(600);
    report.journal = { rect: await rectOf(c, "#journal .journal-panel"), scrollH: await ev(c, `(() => { const p = document.querySelector("#journal .journal-panel"); return { scroll: p.scrollHeight, client: p.clientHeight }; })()`) };
    await shot(c, `${DIR}07-journal-390.png`);
    await jsClick(c, "#journal-close");
    await sleep(400);

    await jsClick(c, "#btn-team");
    await sleep(300);
    await jsClick(c, "#tab-decor");
    await sleep(600);
    report.teamDecor = { rect: await rectOf(c, "#team .team-panel"), scrollH: await ev(c, `(() => { const p = document.querySelector("#team .team-panel"); return { scroll: p.scrollHeight, client: p.clientHeight }; })()`) };
    await shot(c, `${DIR}08-team-decor-390.png`);
    await jsClick(c, "#team-close");
    await sleep(500);

    // ===== 打字动画序列 =====
    for (let i = 0; i < 5; i++) {
      await shot(c, `${RAW}anim-typing-${i}.png`);
      await sleep(120);
    }
    log("打字动画序列完成");

    // ===== 短屏装修态（375×667，验证鱼缸/饮水机/公告板重叠） =====
    await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
    await sleep(900);
    report.decor375 = { scene: await sceneInfo(c) };
    await shot(c, `${RAW}decor-375.png`);
    log(`装修 375 完成 groundY=${report.decor375.scene.groundY.toFixed(2)} shortView=${report.decor375.scene.shortView}`);

    // ===== 重载：喝水动画（scene.t 22s 起 2.5s）=====
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await goto(c, PAGE_URL);
    await waitFor(c, `!!window.__MOYU__`, { label: "reload" });
    await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0","worker-1","worker-2","worker-3"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { label: "sprites reload" });
    await ev(c, `(window.__T0__ = performance.now(), 1)`);
    log("重载完成，等 22s 喝水窗口");
    await sleep(21600);
    await ev(c, INSTALL_RECORDER);
    await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
    for (let i = 0; i < 6; i++) { await shot(c, `${RAW}anim-drink-${i}.png`); await sleep(150); }
    await ev(c, `(window.__REC__ = false, 1)`);
    const drinkFrames = splitFrames(await ev(c, `window.__DC__`));
    writeFileSync(`${RAW}drawcalls-drink.json`, JSON.stringify(drinkFrames, null, 1));
    report.drink = {
      frames: drinkFrames.length,
      workerSrcRows: drinkFrames.map((f) => [...new Set(f.filter((o) => o[0] === "i" && o.at(-1).startsWith("worker")).map((o) => o[2]))]),
      t: await ev(c, `performance.now() - window.__T0__`),
    };
    log(`喝水窗口 frames=${report.drink.frames} sy=${JSON.stringify(report.drink.workerSrcRows)} t=${Math.round(report.drink.t)}ms`);

    // ===== dsf=1 像素分析 =====
    await setViewport(c, { w: 390, h: 844, dsf: 1, mobile: true });
    await sleep(1000);
    report.pixelScene = await sceneInfo(c);
    await shot(c, `${DEF_PIXEL}`);
    report.pixelFrames = (await recordFrames(c, `${RAW}drawcalls-pixel-390.json`, 260)).length;
    log("像素分析截图完成");

    report.errors = c.errors;
    writeFileSync(`${RAW}report2.json`, JSON.stringify(report, null, 2));
    console.log("\n=== SUMMARY ===");
    console.log(JSON.stringify(report, null, 2).slice(0, 7000));
    c.close();
  },
  { timeoutMs: 240_000 },
);