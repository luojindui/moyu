import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, waitFor, sleep, clickAt, installHooks, readHooks } from "./lib.mjs";
await runChrome(async ({ port }) => {
  const c = await openPage(port);
  await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
  await goto(c, "http://127.0.0.1:5173/");
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 15000 });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 20000 });
  await installHooks(c);
  await ev(c, `(() => { window.__FR__=[]; let last=0; const loop=(t)=>{ window.__FR__.push({t, d: t-last}); last=t; requestAnimationFrame(loop); }; requestAnimationFrame(loop); window.__CL__=[]; document.addEventListener("pointerdown",(e)=>{ window.__CL__.push({t:performance.now(), x:e.clientX, y:e.clientY}); }, true); return 1; })()`);
  await sleep(600);
  const n = 20;
  for (let i = 0; i < n; i++) {
    await clickAt(c, 195 + (i % 3 - 1) * 30, 350 + (i % 2) * 20, `lat#${i + 1}`);
    await sleep(120);
  }
  await sleep(400);
  const res = await ev(c, `(() => {
    const fr = window.__FR__.map(f=>f.t); const cl = window.__CL__;
    const lat = cl.map(ev => { const nxt = fr.find(t => t > ev.t); return nxt ? +(nxt - ev.t).toFixed(1) : null; });
    const gaps = window.__FR__.slice(1).map(f=>f.d).filter(d=>d>0);
    gaps.sort((a,b)=>a-b);
    const hud = (window.__PR__.hudMuts||[]).filter(m=>m.dt!=null).map(m=>+m.dt.toFixed(1));
    hud.sort((a,b)=>a-b);
    const pick=(a,p)=>a.length?a[Math.min(a.length-1,Math.floor(a.length*p))]:null;
    return { taps: cl.length, frameLatency: lat, frameLatencyMedian: pick(lat.slice().sort((a,b)=>a-b),0.5), frameLatencyP90: pick(lat.slice().sort((a,b)=>a-b),0.9),
      rafMedianGap: pick(gaps,0.5), rafP10: pick(gaps,0.1), rafP90: pick(gaps,0.9), frames: gaps.length+1,
      hudLatencyMedian: pick(hud,0.5), hudLatencyP90: pick(hud,0.9), hudSamples: hud.length,
      fxTexts: window.__MOYU__.fxTexts(), totalClicks: window.__MOYU__.state.totalClicks };
  })()`);
  console.log(JSON.stringify(res, null, 1));
  c.close();
}, { timeoutMs: 120_000 });
