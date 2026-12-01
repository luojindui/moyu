import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, waitFor, sleep, screenshot } from "./lib.mjs";
const DIR = new URL("./", import.meta.url).pathname;
await runChrome(async ({ port }) => {
  const c = await openPage(port);
  await setViewport(c, { w: 390, h: 844, dsf: 1, mobile: true });
  await goto(c, "http://127.0.0.1:5173/");
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 15000 });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 20000 });
  await sleep(800);
  const out = await ev(c, `(() => {
    const cv = document.getElementById("stage");
    const ctx = cv.getContext("2d");
    const b = cv.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    const pts = [[20,200],[160,200],[180,460],[180,467],[180,468],[230,468],[60,455],[370,455],[130,380],[148,312]];
    const res = [];
    for (const [x, y] of pts) {
      const lx = Math.round((x - b.x) * dpr), ly = Math.round((y - b.y) * dpr);
      const d = ctx.getImageData(lx, ly, 1, 1).data;
      res.push({ page: [x, y], canvasPx: [d[0], d[1], d[2], d[3]], dpr, canvas: { x: b.x, y: b.y, w: b.width, h: b.height } });
    }
    return { res, canvasBacking: [cv.width, cv.height], cssSize: [cv.clientWidth, cv.clientHeight], dpr: devicePixelRatio };
  })()`);
  console.log(JSON.stringify(out, null, 1));
  await screenshot(c, `${DIR}probe-scene-dsf1.png`);
  c.close();
}, { timeoutMs: 90_000 });
