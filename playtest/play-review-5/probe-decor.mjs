// 第五轮补充：375×667 / 1280×800 的"已装修"场景（台灯/地毯/猫窝等需要先买家具才画）。
// 全程真实输入：真实点开小队 → 切工位 → 真实点买齐 8 件家具 → 切视口截图（截图前断言 6 模态 hidden）。
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickSelector, clearModals, shotScene, installHooks, readHooks, installRecorder, recordFrame,
  shots, inputLog, stateSnapshot, uiMeasure,
} from "./lib.mjs";
import { layoutProbe } from "./lib4.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const out = { errors: [], viewports: {}, decor: null };
const save = () => writeFileSync(`${DIR}decor.json`, JSON.stringify({ ...out, inputLog, shots }, null, 1));
const log = (...a) => console.log(...a);
const isOpenJs = (id) => `!document.getElementById("${id}").classList.contains("hidden")`;

async function boot(c) {
  await installHooks(c);
  await installRecorder(c);
  await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 20000, label: "__MOYU__" });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 25000, label: "sprites" });
  await sleep(500);
}
async function recordFrameRetry(c, tries = 12) {
  for (let i = 0; i < tries; i++) {
    const rec = await recordFrame(c, { ms: 120 });
    if (rec && rec.frame && rec.frame.length > 40) return rec;
    await sleep(90);
  }
  return { frames: 0, frame: [] };
}
async function captureClean(c) {
  for (let i = 0; i < 10; i++) {
    const rec = await recordFrameRetry(c);
    const texts = (rec.frame || []).filter((o) => o[0] === "t" || o[0] === "s").map((o) => o[1]);
    if (!texts.some((t) => /丢梗|戳它|老板|巡逻/.test(String(t)))) return rec;
    await sleep(900);
  }
  return await recordFrameRetry(c);
}

async function run() {
  await runChrome(async ({ port }) => {
    const c = await openPage(port);
    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE);
      await boot(c);
      await clearModals(c, "boot");
      out.version = { viaFetch: await ev(c, `fetch("/updates.json").then(r => r.json()).then(j => ({ version: j.version, date: j.date }))`), devHook: await ev(c, `typeof window.__MOYU__`) };
      await ev(c, `window.__MOYU__.grant(1e12)`);
      await sleep(500);
      await clearModals(c, "pre-team");
      // 真实打开摸鱼小队 → 工位页 → 真实点买齐 8 件家具
      await clickSelector(c, "#btn-team", "真实打开摸鱼小队");
      await waitFor(c, isOpenJs("team"), { timeoutMs: 4000, poll: 10 });
      await clickSelector(c, "#tab-decor", "真实切到工位页", { settle: 350 });
      const bought = [];
      for (const id of ["plant", "lamp", "rug", "fridge", "chair", "aquarium", "projector", "catbed"]) {
        const sel = `#team-body button[data-act="decor"][data-id="${id}"]`;
        // 只读滚动（原生 scrollIntoView，仅视图；点击仍是真实 Input.dispatchMouseEvent）
        await ev(c, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (el) el.scrollIntoView({ block: "center", inline: "center" }); return 1; })()`);
        await sleep(120);
        const rec = await clickSelector(c, sel, `真实点击买家具 ${id}`, { settle: 240, scrollIntoView: false });
        const st = await stateSnapshot(c);
        bought.push({ id, clickOk: rec.ok, owned: st.decor.includes(id), decorCount: st.decor.length });
        if (!st.decor.includes(id)) log(`  [warn] 家具 ${id} 未买到`);
        await sleep(100);
      }
      out.decor = { bought, owned: (await stateSnapshot(c)).decor };
      log(`已购家具：${JSON.stringify(out.decor.owned)}`);
      await clickSelector(c, "#team-close", "真实关闭摸鱼小队");
      await waitFor(c, `document.getElementById("team").classList.contains("hidden")`, { timeoutMs: 4000, poll: 10 });
      await sleep(500);

      for (const [tag, w, h, mobile, file] of [["375", 375, 667, true, "B05-decorated-375.png"], ["1280", 1280, 800, false, "C05-decorated-1280.png"]]) {
        await setViewport(c, { w, h, dsf: 2, mobile });
        await sleep(1600);
        await clearModals(c, `decor-${tag}`);
        const ui = await uiMeasure(c);
        const probe = await layoutProbe(c);
        const rec = await captureClean(c);
        const shot = await shotScene(c, `${DIR}${file}`, `${tag} 已装修场景`);
        out.viewports["v" + tag] = { tag, ui, probe, frame: rec.frame, frames: rec.frames, shot };
        log(`[${tag}] 已装修：canvas h=${ui.canvas.h} shop=${ui.shop.h} fabs=${JSON.stringify(ui.fabsGrid)}`);
        save();
      }
      out.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
      save();
    } finally {
      c.close();
    }
  }, { timeoutMs: 300_000 });
}

await run();
out.finishedAt = new Date().toISOString();
save();
console.log("\n=== DECOR DONE ===", "shots:", shots.length, "input:", inputLog.reduce((m, r) => ((m[r.kind] = (m[r.kind] || 0) + 1), m), {}));