import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, waitFor, sleep } from "./lib.mjs";
await runChrome(async ({ port }) => {
  const c = await openPage(port);
  await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
  await goto(c, "http://127.0.0.1:5173/");
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 15000 });
  await sleep(800);
  await ev(c, `window.__MOYU__.grant(1e12)`);
  await sleep(1200);
  // 只做测量：把新手遮罩 class 去掉，让系统角标显形（不改 src，仅 DOM 观测）
  const out = await ev(c, `(() => {
    document.body.classList.remove("onboarding");
    const fab = document.getElementById("btn-team").getBoundingClientRect();
    const items = [...document.querySelectorAll("#btn-team .energy-badge,#btn-team .talent-badge,#btn-team .badge,#btn-arcade .arcade-badge")].map(el => {
      const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return { cls: el.className, text: el.textContent, x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1),
        top: cs.top, right: cs.right, font: cs.fontSize, display: cs.display, zIndex: cs.zIndex };
    });
    return { teamBtn: {x:+fab.x.toFixed(1),y:+fab.y.toFixed(1),w:+fab.width.toFixed(1),h:+fab.height.toFixed(1)},
      items, talentsPoints: window.__MOYU__.state.talents.points, energyLeft: window.__MOYU__.state.energy.left };
  })()`);
  console.log(JSON.stringify(out, null, 1));
  c.close();
}, { timeoutMs: 90_000 });
