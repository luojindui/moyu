// 主截图探针：新手 → 注资买家具 → 连击 → 老板 → 面板 → 放大图 → 像素分析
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
  for (let k = 0; k < starts.length; k++) {
    frames.push(dc.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : dc.length));
  }
  return frames;
}

async function recordFrames(c, file, ms = 200) {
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
  const visible = (sel) => { const el = document.querySelector(sel); return !!el && !el.classList.contains("hidden") && getComputedStyle(el).display !== "none"; };
  const btns = {};
  for (const id of ["btn-arcade","btn-team","btn-mute","btn-journal"]) {
    const el = document.getElementById(id);
    const b = el.getBoundingClientRect();
    btns[id] = { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), radius:getComputedStyle(el).borderRadius, fontSize:getComputedStyle(el).fontSize, bg:getComputedStyle(el).backgroundColor, border:getComputedStyle(el).borderColor };
  }
  const cardInfo = (el) => {
    const pick = (q) => el.querySelector(q);
    const clip = (n) => n.scrollWidth > n.clientWidth + 1;
    const b = el.getBoundingClientRect();
    return { w: Math.round(b.width), h: Math.round(b.height),
      name: pick(".shop-name").textContent, nameClip: clip(pick(".shop-name")),
      next: pick(".shop-next").textContent, nextClip: clip(pick(".shop-next")),
      value: pick(".shop-value").textContent, cost: pick(".shop-cost").textContent,
      remain: pick(".shop-remain").textContent, remainClip: clip(pick(".shop-remain")),
      affordable: el.classList.contains("affordable"), disabled: el.disabled };
  };
  const cards = [...document.querySelectorAll(".shop-card")].map(cardInfo);
  const toast = document.getElementById("dom-toast");
  const toastVis = toast && toast.classList.contains("show") && getComputedStyle(toast).opacity !== "0";
  return {
    viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
    hud: r("#hud"), questVisible: visible("#quest"), quest: r("#quest"), hudSub: r(".hud-sub"),
    stage: r("#stage-wrap"), shop: r("#shop"), shopCards: r("#shop-cards"),
    buttons: btns,
    hudMoyuText: document.querySelector(".hud-moyu").textContent,
    hudSubText: document.querySelector(".hud-sub").innerText,
    shopScroll: (() => { const el = document.getElementById("shop-cards"); return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, visibleCards: +(el.clientWidth / 140).toFixed(2) }; })(),
    cards,
    onboardingClass: document.body.classList.contains("onboarding"),
    toastVisible: toastVis, toastRect: toastVis ? r("#dom-toast") : null,
    panels: {
      journal: visible("#journal"), team: visible("#team"), cards: visible("#cards"),
      arcade: visible("#arcade"), bossChoice: visible("#boss-choice"), welcome: visible("#welcome"),
    },
    colors: {
      hudBg: cs("#hud", "backgroundColor"), hudMain: cs(".hud-moyu", "color"),
      hudSub: cs(".hud-sub", "color"), hudRank: cs("#hud-rank", "color"),
      shopBg: cs("#shop", "backgroundColor"), cardBg: cs(".shop-card", "backgroundColor"),
      cardName: cs(".shop-name", "color"), cardNext: cs(".shop-next", "color"),
      cardRemain: cs(".shop-remain", "color"), cardCost: cs(".shop-cost", "color"),
      cardFlavor: cs(".shop-flavor", "color"),
      emSize: cs(".shop-name", "fontSize"), nextSize: cs(".shop-next", "fontSize"),
      remainSize: cs(".shop-remain", "fontSize"), costSize: cs(".shop-cost", "fontSize"),
      stageCursor: cs("#stage", "cursor"),
    },
    decor: window.__MOYU__?.state?.decor,
    moyu: window.__MOYU__?.state?.moyu,
    fps: window.__MOYU__?.fps,
  };
})()`;

async function snap(c) {
  return ev(c, UI_SNAP);
}

await runChrome(
  async ({ port }) => {
    const c = await openPage(port);
    const report = {};
    const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

    // ============ A. 新手 390×844 ============
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await goto(c, PAGE_URL);
    await waitFor(c, `!!window.__MOYU__`, { label: "__MOYU__" });
    await waitFor(
      c,
      `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0","worker-1","worker-2","worker-3"].every(k => a[k] === "loaded" || a[k] === "error"); })()`,
      { label: "sprites" },
    );
    await ev(c, `(window.__T0__ = performance.now(), 1)`);
    // 首屏：先抓一张带 toast 的（证据：toast 挡住场景上部）
    await sleep(600);
    await shot(c, `${RAW}toast-overlay-390.png`);
    log("捕捉 toast 覆盖截图");
    // 等 toast 消失 + 动画稳定
    await waitFor(c, `(() => { const t = document.getElementById("dom-toast"); return !t || !t.classList.contains("show") || getComputedStyle(t).opacity === "0"; })()`, { timeoutMs: 6000, label: "toast gone" });
    await sleep(500);
    report.newbie390 = { scene: await sceneInfo(c), ui: await snap(c) };
    await shot(c, `${DIR}01-newbie-390.png`);
    const newbieFrames = await recordFrames(c, `${RAW}drawcalls-newbie-390.json`);
    // 商店放大（新手态：混合可买/不可买文案）
    {
      const shop = await rectOf(c, "#shop");
      await shot(c, `${RAW}shop-zoom-newbie-390.png`, { x: shop.x, y: shop.y - 4, width: shop.w, height: shop.h + 4, scale: 2 });
    }
    log(`新手 390 完成，帧数 ${newbieFrames.length}`);

    // ============ B. 新手 375×667 ============
    await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
    await sleep(900);
    report.newbie375 = { scene: await sceneInfo(c), ui: await snap(c) };
    await shot(c, `${DIR}02-newbie-375.png`);
    const frames375 = await recordFrames(c, `${RAW}drawcalls-newbie-375.json`);
    log(`新手 375 完成，帧数 ${frames375.length}`);

    // ============ C. 回 390，注资买齐 8 件家具 ============
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await sleep(600);
    await ev(c, `window.__MOYU__.grant(3e9)`);
    await sleep(200);
    await jsClick(c, "#btn-team");
    await sleep(400);
    await jsClick(c, "#tab-decor");
    await sleep(500);
    const decorIds = ["plant", "lamp", "rug", "fridge", "chair", "aquarium", "projector", "catbed"];
    for (const id of decorIds) {
      const r = await ev(
        c,
        `(() => { const b = document.querySelector('button[data-act="decor"][data-id="${id}"]'); if (!b) return "missing"; if (b.disabled) return "disabled"; b.click(); return "clicked"; })()`,
      );
      log(`buy ${id}: ${r}`);
      await sleep(260);
    }
    await sleep(400);
    report.decorState = await ev(c, `window.__MOYU__.state.decor`);
    await shot(c, `${RAW}team-decor-full-390.png`);
    await jsClick(c, "#team-close");
    await sleep(2400); // 等 toast 消失
    report.decor390 = { scene: await sceneInfo(c), ui: await snap(c) };
    await shot(c, `${DIR}03-decor-390.png`);
    const decorFrames = await recordFrames(c, `${RAW}drawcalls-decor-390.json`);
    log(`装修 390 完成，decor=${JSON.stringify(report.decorState)} 帧数 ${decorFrames.length}`);

    // ============ D. 桌面 1280×800 ============
    await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
    await sleep(1200);
    report.decor1280 = { scene: await sceneInfo(c), ui: await snap(c) };
    await shot(c, `${DIR}04-decor-1280.png`);
    const frames1280 = await recordFrames(c, `${RAW}drawcalls-decor-1280.json`);
    log(`装修 1280 完成，帧数 ${frames1280.length}`);

    // ============ E. 回 390，连击 ============
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await sleep(800);
    // tap 12 下（间隔 110ms），围绕工位中心区域
    const pos = [
      [195, 300], [185, 320], [205, 310], [195, 330], [190, 300], [200, 320],
      [195, 340], [185, 310], [205, 330], [195, 320], [190, 330], [200, 300],
    ];
    for (const [x, y] of pos) {
      await tap(c, x, y);
      await sleep(105);
    }
    const fx = await ev(c, `window.__MOYU__.fxTexts()`);
    await shot(c, `${DIR}05-combo-390.png`);
    await sleep(180);
    await shot(c, `${RAW}05b-combo-390-after180ms.png`);
    report.combo = { fxTexts: fx, comboState: await ev(c, `(() => { const s = window.__MOYU__.state; return { totalClicks: s.totalClicks }; })()`) };
    log(`连击完成 fx=${fx.length}`);

    // 连击后卡片弹窗会自动出现（totalClicks>=8 且停手 800ms）→ 抓卡片面板
    await waitFor(c, `!document.getElementById("cards").classList.contains("hidden")`, { timeoutMs: 6000, label: "cards modal" });
    await sleep(500);
    await shot(c, `${RAW}cards-modal-390.png`);
    report.cardsModal = { rect: await rectOf(c, "#cards .cards-panel") };
    await jsClick(c, "#cards-skip");
    await sleep(400);
    log("卡片面板已抓并关闭");

    // ============ F. 回合制老板 ============
    await ev(c, `window.__MOYU__.forceBoss('choice')`);
    await waitFor(c, `!document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 8000, label: "boss choice" });
    await sleep(450);
    report.boss = { rect: await rectOf(c, "#boss-choice .boss-box"), tell: await ev(c, `document.getElementById("boss-tell").textContent`), opts: await ev(c, `[...document.querySelectorAll("#boss-opts button")].map(b=>b.textContent)`) };
    await shot(c, `${DIR}06-boss-choice-390.png`);
    log("老板 choice 已抓");
    // 等它结束（不答题）
    await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 20000, label: "boss end" });
    await sleep(600);

    // ============ G. 日报 / 小队 / 商店放大 ============
    await jsClick(c, "#btn-journal");
    await sleep(600);
    report.journal = { rect: await rectOf(c, "#journal .journal-panel") };
    await shot(c, `${DIR}07-journal-390.png`);
    await jsClick(c, "#journal-close");
    await sleep(400);

    await jsClick(c, "#btn-team");
    await sleep(300);
    await jsClick(c, "#tab-decor");
    await sleep(600);
    await shot(c, `${DIR}08-team-decor-390.png`);
    report.teamPanel = { rect: await rectOf(c, "#team .team-panel") };
    await jsClick(c, "#tab-colleagues");
    await sleep(400);
    await shot(c, `${DIR}08b-team-colleagues-390.png`);
    await jsClick(c, "#team-close");
    await sleep(400);

    {
      const shop = await rectOf(c, "#shop");
      await shot(c, `${DIR}09-shop-zoom-390.png`, { x: shop.x, y: shop.y - 4, width: shop.w, height: shop.h + 4, scale: 2 });
      await shot(c, `${RAW}shop-zoom-decor-390.png`, { x: shop.x, y: shop.y - 4, width: shop.w, height: shop.h + 4, scale: 3 });
    }
    log("面板与商店截图完成");

    // ============ H. 打字动画序列（7fps → 143ms/帧） ============
    const animDir = `${RAW}anim-typing`;
    await ev(c, `window.__T_TYPING__ = performance.now()`);
    for (let i = 0; i < 5; i++) {
      await shot(c, `${animDir}-${i}.png`);
      await sleep(120);
    }

    // ============ I. 喝水动画（scene.t ≈ 22s 起，持续 2.5s） ============
    // 重新加载让 scene.t 归零，装修状态来自存档
    await goto(c, PAGE_URL);
    await waitFor(c, `!!window.__MOYU__`, { label: "reload __MOYU__" });
    await waitFor(
      c,
      `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0","worker-1","worker-2","worker-3"].every(k => a[k] === "loaded" || a[k] === "error"); })()`,
      { label: "sprites reload" },
    );
    await ev(c, `(window.__T0__ = performance.now(), 1)`);
    log("重载完成，等待 22s 喝水窗口…");
    // 等到 t≈22.4s
    await sleep(21500);
    await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
    for (let i = 0; i < 6; i++) {
      await shot(c, `${RAW}anim-drink-${i}.png`);
      await sleep(160);
    }
    await ev(c, `(window.__REC__ = false, 1)`);
    const drinkFrames = splitFrames(await ev(c, `window.__DC__`));
    writeFileSync(`${RAW}drawcalls-drink.json`, JSON.stringify(drinkFrames, null, 1));
    const rows = drinkFrames.map((f) => f.filter((o) => o[0] === "i" && o.at(-1).startsWith("worker")).map((o) => o[2]));
    report.drinkRows = rows; // drawImage sy: 32=typing(row2), 80=drinking(row5)
    log(`喝水窗口帧数 ${drinkFrames.length} sy=${JSON.stringify(rows)}`);
    report.decorAfterReload = await ev(c, `window.__MOYU__.state.decor`);
    await shot(c, `${RAW}decor-after-reload-390.png`);

    // ============ J. dsf=1 像素分析截图 ============
    await setViewport(c, { w: 390, h: 844, dsf: 1, mobile: true });
    await sleep(900);
    report.pixelScene = await sceneInfo(c);
    await shot(c, `${DEF_PIXEL}`);
    const pixelFrames = await recordFrames(c, `${RAW}drawcalls-pixel-390.json`);
    log(`像素分析截图完成 帧数 ${pixelFrames.length}`);

    report.errors = c.errors;
    writeFileSync(`${RAW}report.json`, JSON.stringify(report, null, 2));
    console.log("\n=== REPORT SUMMARY ===");
    console.log(
      JSON.stringify(
        {
          newbie390: report.newbie390?.scene,
          newbie375: report.newbie375?.scene,
          decor390: report.decor390?.scene,
          decor1280: report.decor1280?.scene,
          hudNewbie: report.newbie390?.ui?.hud,
          hudDecor: report.decor390?.ui?.hud,
          shopNewbie: report.newbie390?.ui?.shop,
          shopDecor: report.decor390?.ui?.shop,
          buttons390: report.newbie390?.ui?.buttons,
          buttons1280: report.decor1280?.ui?.buttons,
          drinkRows: report.drinkRows,
          errors: report.errors,
        },
        null,
        2,
      ),
    );
    c.close();
  },
  { timeoutMs: 240_000 },
);
