import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, waitFor, sleep, shotClean } from "./lib.mjs";
const DIR = new URL("./", import.meta.url).pathname;
await runChrome(async ({ port }) => {
  const c = await openPage(port);
  await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
  await goto(c, "http://127.0.0.1:5173/");
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 15000 });
  await sleep(1200);
  const report = async (tag) => {
    const r = await ev(c, `(() => {
      const out = [];
      for (const el of document.querySelectorAll("#fabs *")) {
        const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        out.push({ tag: el.tagName, id: el.id, cls: String(el.className||""), text: el.textContent.trim().slice(0,20),
          rect: {x:+b.x.toFixed(1),y:+b.y.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)},
          pos: cs.position, top: cs.top, right: cs.right, left: cs.left, display: cs.display, parent: el.parentElement && (el.parentElement.id || el.parentElement.className) });
      }
      const fb = document.getElementById("fabs").getBoundingClientRect();
      return { fabBox: {x:fb.x,y:fb.y,w:fb.width,h:fb.height}, items: out, onboarding: document.body.classList.contains("onboarding") };
    })()`);
    console.log(tag, JSON.stringify(r, null, 1));
  };
  await report("NEWBIE");
  // 完成新手：注入巨款并等到 onboarding 结束 + 天赋点出现
  await ev(c, `window.__MOYU__.grant(1e12)`);
  await sleep(1500);
  await ev(c, `(() => { const s=window.__MOYU__; return 1; })()`);
  await report("AFTER_GRANT");
  // 制造天赋点：prestige? 用 reset? 不折腾，直接看当前
  c.close();
}, { timeoutMs: 90_000 });
