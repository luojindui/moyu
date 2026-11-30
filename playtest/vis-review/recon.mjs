// 侦察：视口数字 / 背景与布局 / 场景绘制调用（用于精确量 props 尺寸）
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, waitFor, sleep, shot, sceneInfo, rectOf, jsClick } from "./lib/cdp.mjs";

const PAGE_URL = "http://127.0.0.1:5173/";
const OUT = new URL("./raw/", import.meta.url).pathname;
const SHOT = new URL("./", import.meta.url).pathname;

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
    const a = starts[k];
    const b = k + 1 < starts.length ? starts[k + 1] : dc.length;
    frames.push(dc.slice(a, b));
  }
  return frames;
}

async function uiSnapshot(c) {
  return ev(
    c,
    `(() => {
      const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; };
      const cs = (sel, p) => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[p] : null; };
      const btns = {};
      for (const id of ["btn-arcade","btn-team","btn-mute","btn-journal"]) {
        btns[id] = r("#" + id);
        btns[id].fontSize = cs("#" + id, "fontSize");
        btns[id].radius = cs("#" + id, "borderRadius");
      }
      const cards = [...document.querySelectorAll(".shop-card")].map((el) => {
        const name = el.querySelector(".shop-name");
        const next = el.querySelector(".shop-next");
        const remain = el.querySelector(".shop-remain");
        const cost = el.querySelector(".shop-cost");
        const b = el.getBoundingClientRect();
        return {
          w: Math.round(b.width), h: Math.round(b.height),
          name: name.textContent, nameClipped: name.scrollWidth > name.clientWidth + 1,
          next: next.textContent, nextClipped: next.scrollWidth > next.clientWidth + 1,
          nextH: Math.round(next.getBoundingClientRect().height),
          remain: remain.textContent, remainClipped: remain.scrollWidth > remain.clientWidth + 1,
          cost: cost.textContent, affordable: el.classList.contains("affordable"),
        };
      });
      return {
        viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, scrollbar: innerWidth - document.documentElement.clientWidth },
        bodyClass: document.body.className,
        hud: r("#hud"), hudSub: r(".hud-sub"), quest: r("#quest"), stage: r("#stage-wrap"), shop: r("#shop"), shopCards: r("#shop-cards"),
        buttons: btns,
        hudMoyu: (() => { const el = document.querySelector(".hud-moyu"); return { text: el.textContent, rect: r(".hud-moyu") }; })(),
        hudSubText: document.querySelector(".hud-sub")?.innerText,
        shopScroll: (() => { const el = document.getElementById("shop-cards"); return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, cards: cards.length }; })(),
        cards,
        panels: {
          journal: !document.getElementById("journal").classList.contains("hidden"),
          team: !document.getElementById("team").classList.contains("hidden"),
          cards: !document.getElementById("cards").classList.contains("hidden"),
          arcade: !document.getElementById("arcade").classList.contains("hidden"),
          bossChoice: !document.getElementById("boss-choice").classList.contains("hidden"),
          welcome: !document.getElementById("welcome").classList.contains("hidden"),
        },
        assets: window.__MOYU__?.assets,
        activity: window.__MOYU__?.activity,
        fps: window.__MOYU__?.fps,
        frames: window.__MOYU__?.frames,
      };
    })()`,
  );
}

await runChrome(async ({ port }) => {
  const c = await openPage(port);
  const report = {};

  // ---------- 390×844 ----------
  await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
  await goto(c, PAGE_URL);
  await waitFor(c, `!!window.__MOYU__`, { label: "__MOYU__" });
  await waitFor(
    c,
    `(() => { const a = window.__MOYU__.assets || {}; const need = ["computer","cooler","worker-0","worker-1","worker-2","worker-3"]; return need.every((k) => a[k] === "loaded") || need.some((k) => a[k] === "error"); })()`,
    { label: "sprites loaded" },
  );
  await sleep(1200);
  report.s390 = { scene: await sceneInfo(c), ui: await uiSnapshot(c) };
  await shot(c, `${OUT}recon-390.png`);

  // 记录一帧绘制调用（资产已就绪）
  await ev(c, INSTALL_RECORDER);
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(180);
  await ev(c, `(window.__REC__ = false, 1)`);
  const dc = await ev(c, `window.__DC__`);
  writeFileSync(`${OUT}drawcalls-390.json`, JSON.stringify(splitFrames(dc), null, 1));
  report.s390.drawFrameCount = splitFrames(dc).length;

  // ---------- 375×667 ----------
  await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
  await sleep(900);
  report.s375 = { scene: await sceneInfo(c), ui: await uiSnapshot(c) };
  await shot(c, `${OUT}recon-375.png`);
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(180);
  await ev(c, `(window.__REC__ = false, 1)`);
  writeFileSync(`${OUT}drawcalls-375.json`, JSON.stringify(splitFrames(await ev(c, `window.__DC__`)), null, 1));

  // ---------- 1280×800 ----------
  await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
  await sleep(900);
  report.s1280 = { scene: await sceneInfo(c), ui: await uiSnapshot(c) };
  await shot(c, `${OUT}recon-1280.png`);
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(180);
  await ev(c, `(window.__REC__ = false, 1)`);
  writeFileSync(`${OUT}drawcalls-1280.json`, JSON.stringify(splitFrames(await ev(c, `window.__DC__`)), null, 1));

  // ---------- 存档键名/状态结构（后续装修用） ----------
  report.saveKeys = await ev(c, `Object.keys(localStorage)`);
  report.stateSample = await ev(c, `(() => { const s = window.__MOYU__.state; return { moyu: s.moyu, decor: s.decor, totalClicks: s.totalClicks, rank: s.rankIndex }; })()`);
  report.errors = c.errors;
  writeFileSync(`${OUT}recon.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2).slice(0, 6000));
  c.close();
}, { timeoutMs: 120_000 });