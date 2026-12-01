// 线上第二次冒烟：真实点击 40 下 → 买第一件升级 → onboarding 结束 → 量角标是否收进 44px 按钮
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import { openPage, setViewport, goto, ev, sleep, clickSelector, waitFor, shotClean, shotPanel, uiMeasure, modalState } from "./lib.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE_URL = "https://luojindui.github.io/moyu/";
const out = { url: PAGE_URL, startedAt: new Date().toISOString(), taps: 0 };

await runChrome(async ({ port }) => {
  const c = await openPage(port);
  try {
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await goto(c, PAGE_URL);
    await waitFor(c, `!!document.getElementById("stage")`, { timeoutMs: 20000 });
    await sleep(1500);
    const cv = await ev(c, `(() => { const b = document.getElementById("stage").getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
    // 真实点击 40 下（每下 110ms）
    for (let i = 0; i < 40; i++) {
      const x = cv.x + cv.w * (0.42 + (i % 5) * 0.04);
      const y = cv.y + cv.h * (0.55 + (i % 3) * 0.03);
      await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0, pointerType: "mouse" });
      await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" });
      await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" });
      out.taps += 1;
      await sleep(90);
    }
    await sleep(1200);
    // 关掉可能弹出的今日摸鱼卡（真实点击）
    for (let i = 0; i < 3; i++) {
      const st = await modalState(c);
      if (!Object.values(st).some(Boolean)) break;
      if (st.cards) await clickSelector(c, "#cards-skip", "今天先不选", { settle: 300 });
      else if (st.welcome) await clickSelector(c, "#welcome-ok", "继续摸鱼", { settle: 300 });
      else break;
    }
    // 找一张可买的升级卡（真实点击）
    const affordable = await ev(c, `[...document.querySelectorAll("#shop-cards .shop-card")].map(c => ({ id: c.dataset.upgrade, ok: c.classList.contains("affordable"), cost: c.querySelector(".shop-cost b")?.textContent })).filter(x => x.ok)`);
    out.affordable = affordable;
    let bought = null;
    if (affordable.length) {
      const rec = await clickSelector(c, `#shop-cards .shop-card[data-upgrade="${affordable[0].id}"]`, `买升级 ${affordable[0].id}`, { settle: 500 });
      bought = { id: affordable[0].id, hitOk: rec.ok };
    }
    out.bought = bought;
    await sleep(700);
    out.onboarding = await ev(c, `document.body.classList.contains("onboarding")`);
    out.ui = await uiMeasure(c);
    await shotClean(c, `${DIR}E03-live-after-onboarding-390.png`, "线上新手期后");
    // 角标检查
    const fabs = out.ui.fabs;
    out.badgeCheck = fabs.map((f) => ({ id: f.id, rect: { x: f.x, y: f.y, w: f.w, h: f.h },
      badges: (f.badges || []).map((b) => ({ cls: b.cls, text: b.text, rect: { x: b.x, y: b.y, w: b.w, h: b.h }, inside: b.inside })) }));
    out.errors = c.errors || [];
    writeFileSync(`${DIR}deploy-verify2.json`, JSON.stringify(out, null, 1));
    console.log(JSON.stringify({ version: out.aboutVersion, taps: out.taps, affordable: affordable.slice(0, 3), bought, onboarding: out.onboarding, badgeCheck: out.badgeCheck, errors: out.errors }, null, 1));
  } finally {
    try { c.close(); } catch {}
  }
}, { timeoutMs: 150_000 });
