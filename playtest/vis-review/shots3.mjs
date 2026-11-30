// 补拍：干净的 dsf=1 像素分析图 + 干净打字动画帧
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, waitFor, sleep, shot, ev } from "./lib/cdp.mjs";

const PAGE_URL = "http://127.0.0.1:5173/";
const RAW = new URL("./raw/", import.meta.url).pathname;

const REC = `(() => {
  if (window.__DC_INSTALLED__) return "already";
  window.__DC_INSTALLED__ = true; window.__DC__ = []; window.__REC__ = false;
  const P = CanvasRenderingContext2D.prototype;
  const fr = P.fillRect;
  P.fillRect = function (x,y,w,h) { if (window.__REC__) window.__DC__.push(["r",x,y,w,h,String(this.fillStyle)]); return fr.call(this,x,y,w,h); };
  const di = P.drawImage;
  P.drawImage = function (...a) { if (window.__REC__) { const im=a[0]; window.__DC__.push(["i",...a.slice(1),(im&&(im.currentSrc||im.src))?String(im.currentSrc||im.src).split("/").pop():"?"]); } return di.apply(this,a); };
  const ar = P.arc;
  P.arc = function (x,y,r,s,e,cc){ if (window.__REC__) window.__DC__.push(["a",x,y,r,String(this.fillStyle),String(this.strokeStyle)]); return ar.call(this,x,y,r,s,e,cc); };
  const ft = P.fillText;
  P.fillText = function (t,x,y){ if (window.__REC__) window.__DC__.push(["t",String(t),x,y,String(this.fillStyle),this.font]); return ft.apply(this,arguments); };
  return "installed";
})()`;

function splitFrames(dc) {
  const starts = [];
  for (let i = 0; i < dc.length; i++) { const op = dc[i]; if (op[0]==="r" && op[1]===0 && op[2]===0 && op[5]==="#3a3f5c") starts.push(i); }
  const frames = [];
  for (let k = 0; k < starts.length; k++) frames.push(dc.slice(starts[k], k+1<starts.length?starts[k+1]:dc.length));
  return frames;
}

const CLEAN = `(() => {
  const banner = 0;
  const t = document.getElementById("dom-toast");
  const toast = !!t && t.classList.contains("show");
  const open = ["journal","team","cards","arcade","boss-choice","welcome"].filter(id => { const el = document.getElementById(id); return el && !el.classList.contains("hidden"); });
  const bossBanner = (() => { const c = document.getElementById("stage"); return false; })();
  return { toast, open, bossChoice: !document.getElementById("boss-choice").classList.contains("hidden") };
})()`;

await runChrome(async ({ port }) => {
  const c = await openPage(port);
  await setViewport(c, { w: 390, h: 844, dsf: 1, mobile: true });
  await goto(c, PAGE_URL);
  await waitFor(c, `!!window.__MOYU__`, { label: "__MOYU__" });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0","worker-1","worker-2","worker-3"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { label: "sprites" });
  await sleep(1200);
  console.log("clean check:", JSON.stringify(await ev(c, CLEAN)));
  // 记录一帧（dsf=1，像素与截图 1:1）
  await ev(c, REC);
  await ev(c, `(window.__DC__ = [], window.__REC__ = true, 1)`);
  await sleep(200);
  await ev(c, `(window.__REC__ = false, 1)`);
  const frames = splitFrames(await ev(c, `window.__DC__`));
  writeFileSync(`${RAW}drawcalls-pixel-390.json`, JSON.stringify(frames, null, 1));
  await shot(c, `${RAW}pixel-dsf1-390.png`);
  console.log("dsf1 frames:", frames.length, "scene info:", JSON.stringify(await ev(c, `(() => { const cv = document.getElementById("stage"); const r = cv.getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height, dpr: devicePixelRatio, iw: cv.width, ih: cv.height }; })()`)));
  await sleep(600);
  await shot(c, `${RAW}pixel-dsf1-390-b.png`);
  console.log("clean check 2:", JSON.stringify(await ev(c, CLEAN)));

  // dsf=2 干净打字帧
  await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
  await sleep(900);
  console.log("clean check 3:", JSON.stringify(await ev(c, CLEAN)));
  for (let i = 0; i < 5; i++) { await shot(c, `${RAW}anim-typing-${i}.png`); await sleep(120); }
  console.log("typing frames done, clean:", JSON.stringify(await ev(c, CLEAN)));
  c.close();
}, { timeoutMs: 120_000 });