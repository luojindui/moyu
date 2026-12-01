// 线上部署冒烟验证：真实点击 + 版本/布局/角标检查（生产包，无 dev 钩子）
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, sleep, clickSelector, waitFor, shotClean, shotPanel, uiMeasure } from "./lib.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE_URL = "https://luojindui.github.io/moyu/";
const out = { url: PAGE_URL, startedAt: new Date().toISOString() };

await runChrome(async ({ port }) => {
  const c = await openPage(port);
  try {
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await goto(c, PAGE_URL);
    await waitFor(c, `!!document.getElementById("stage") && !!document.getElementById("hud-moyu")`, { timeoutMs: 20000, label: "page" });
    await sleep(1500);
    out.devHooks = await ev(c, `typeof window.__MOYU__`); // 生产应为 undefined
    out.hudText = await ev(c, `document.getElementById("hud-moyu").textContent`);
    out.canvas = await ev(c, `(() => { const b = document.getElementById("stage").getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
    // 真实点击打开日报，读版本号
    await clickSelector(c, "#btn-journal", "打开日报", { settle: 300 });
    await waitFor(c, `(() => { const el = document.getElementById("journal"); return !el.classList.contains("hidden") && el.getBoundingClientRect().height > 1; })()`, { timeoutMs: 4000, label: "journal" });
    out.aboutVersion = await ev(c, `document.getElementById("about-version")?.textContent ?? ""`);
    await shotPanel(c, `${DIR}E01-live-journal-390.png`, "journal", "线上日报");
    await clickSelector(c, "#journal-close", "关闭日报", { settle: 300 });
    await waitFor(c, `document.getElementById("journal").classList.contains("hidden")`, { timeoutMs: 3000, label: "journal closed" });
    // 真实点击关闭可能弹出的欢迎/摸鱼卡（线上可能触发离线/每日卡）
    for (let i = 0; i < 4; i++) {
      const st = await ev(c, `(() => { const ids=["cards","team","journal","arcade","welcome","boss-choice"]; return Object.fromEntries(ids.map(id=>{const el=document.getElementById(id);return [id, !!el && !el.classList.contains("hidden") && getComputedStyle(el).display!=="none" && el.getBoundingClientRect().height>1];})); })()`);
      const open = Object.entries(st).filter(([,v]) => v).map(([k]) => k);
      if (!open.length) break;
      for (const id of open) {
        const sel = id === "cards" ? "#cards-skip" : id === "welcome" ? "#welcome-ok" : `#${id}-close`;
        await clickSelector(c, sel, `关闭 ${id}`, { settle: 250 }).catch(() => {});
      }
    }
    await shotClean(c, `${DIR}E02-live-main-390.png`, "线上主画面");
    out.ui = await uiMeasure(c);
    out.errors = c.errors || [];
    out.ok = true;
    writeFileSync(`${DIR}deploy-verify.json`, JSON.stringify(out, null, 1));
    console.log(JSON.stringify({
      aboutVersion: out.aboutVersion, devHooks: out.devHooks, hud: out.hudText,
      fabs: out.ui.fabs.map((f) => [f.id, f.x, f.y, f.w, f.h]),
      badges: out.ui.fabs.map((f) => (f.badges || []).map((b) => [b.cls, b.text, b.inside])),
      cols: [...new Set(out.ui.fabs.map((f) => f.x))].length, rows: [...new Set(out.ui.fabs.map((f) => f.y))].length,
      errors: out.errors,
    }, null, 1));
  } finally {
    try { c.close(); } catch {}
  }
}, { timeoutMs: 120_000 });

