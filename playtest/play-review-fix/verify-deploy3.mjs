// 线上第三次冒烟：真实点击「小队→工位→使用精力」结束 onboarding，验证 FAB 2×2 与角标收进按钮
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, sleep, clickSelector, waitFor, shotClean, uiMeasure } from "./lib.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE_URL = "https://luojindui.github.io/moyu/";
const out = { url: PAGE_URL, startedAt: new Date().toISOString() };

await runChrome(async ({ port }) => {
  const c = await openPage(port);
  try {
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await goto(c, PAGE_URL);
    await waitFor(c, `!!document.getElementById("stage")`, { timeoutMs: 20000 });
    await sleep(1500);
    out.versionBefore = await ev(c, `document.getElementById("hud-moyu")?.textContent ?? ""`);
    // 真实点击：打开小队 → 工位 tab
    await clickSelector(c, "#btn-team", "打开摸鱼小队", { settle: 300 });
    await waitFor(c, `(() => { const el = document.getElementById("team"); return !el.classList.contains("hidden"); })()`, { timeoutMs: 4000, label: "team" });
    await clickSelector(c, "#tab-decor", "切到工位", { settle: 500 });
    // 真实点击使用一个精力项（免费，且会让 notNewbie=true → onboarding 结束）
    out.energyBtn = await ev(c, `(() => { const b = document.querySelector('#team-body button[data-act="energy"]'); if (!b) return null;
      const r = b.getBoundingClientRect(); return { id: b.dataset.id, disabled: b.disabled, x: r.x, y: r.y, w: r.width, h: r.height, text: b.textContent }; })()`);
    if (out.energyBtn && !out.energyBtn.disabled) {
      const rec = await clickSelector(c, `#team-body button[data-act="energy"]`, "使用精力", { settle: 500 });
      out.energyUsed = rec.ok;
    }
    await clickSelector(c, "#team-close", "关闭摸鱼小队", { settle: 400 });
    await sleep(800);
    out.onboarding = await ev(c, `document.body.classList.contains("onboarding")`);
    out.ui = await uiMeasure(c);
    await shotClean(c, `${DIR}E04-live-onboarding-done-390.png`, "线上新手期结束");
    out.badgeCheck = out.ui.fabs.map((f) => ({ id: f.id, rect: { x: f.x, y: f.y, w: f.w, h: f.h },
      badges: (f.badges || []).map((b) => ({ cls: b.cls, text: b.text, rect: { x: b.x, y: b.y, w: b.w, h: b.h }, inside: b.inside })) }));
    out.groups = { cols: [...new Set(out.ui.fabs.map((f) => f.x))].length, rows: [...new Set(out.ui.fabs.map((f) => f.y))].length };
    out.errors = c.errors || [];
    writeFileSync(`${DIR}deploy-verify3.json`, JSON.stringify(out, null, 1));
    console.log(JSON.stringify({ energyBtn: out.energyBtn, energyUsed: out.energyUsed, onboarding: out.onboarding,
      groups: out.groups, badgeCheck: out.badgeCheck, errors: out.errors }, null, 1));
  } finally {
    try { c.close(); } catch {}
  }
}, { timeoutMs: 120_000 });
