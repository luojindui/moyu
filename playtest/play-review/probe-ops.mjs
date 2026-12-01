import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, waitFor, sleep, installRecorder, recordFrame } from "./lib.mjs";
const DIR = new URL("./", import.meta.url).pathname;
await runChrome(async ({ port }) => {
  const c = await openPage(port);
  await setViewport(c, { w: 390, h: 844, dsf: 1, mobile: true });
  await goto(c, "http://127.0.0.1:5173/");
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 15000 });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 20000 });
  await sleep(700);
  await installRecorder(c);
  const frame = (await recordFrame(c)).frame;
  const pts = [[148, 181], [180, 329], [180, 337], [60, 324], [370, 324], [20, 69], [160, 69]];
  const out = [];
  for (const [px, py] of pts) {
    const hits = [];
    frame.forEach((o, idx) => {
      if (o[0] === "r") {
        const [, x, y, w, h, color, alpha] = o;
        if (px >= x && px < x + w && py >= y && py < y + h) hits.push({ idx, kind: "rect", color, alpha, x, y, w, h });
      } else if (o[0] === "i") {
        const [, sx, sy, sw, sh, dx, dy, dw, dh, name, alpha] = o;
        if (px >= dx && px < dx + dw && py >= dy && py < dy + dh) hits.push({ idx, kind: "sprite", name, alpha, dx, dy, dw, dh });
      } else if (o[0] === "a") {
        const [, x, y, r, fill, stroke, alpha] = o;
        const inside = (px - x) ** 2 + (py - y) ** 2 <= r * r;
        if (inside) hits.push({ idx, kind: "arc", fill, stroke, alpha, x, y, r });
      }
    });
    out.push({ canvasLocal: [px, py], hits });
  }
  console.log(JSON.stringify(out, null, 1));
  c.close();
}, { timeoutMs: 90_000 });
