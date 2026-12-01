// 补充实测：390 干净主场景（无丢梗/巡逻横幅）+ 回合制老板"答对"金额结果 + 第二次结算时长样本
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, waitFor, sleep,
  clickSelector, wheelAt, modalState, clearModals, shotScene, shotPanel,
  installHooks, installRecorder, recordFrame, uiMeasure, stateSnapshot,
  installBossObserver, readBossObserver, readHooks, shots, inputLog,
} from "./lib.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const out = { startedAt: new Date().toISOString(), errors: [], bossRounds: [], clean: {}, inputLog: [] };
const save = () => writeFileSync(`${DIR}supp.json`, JSON.stringify({ ...out, shots, inputLog }, null, 1));

async function wheelUntilVisible(c, sel, containerSel, label) {
  for (let i = 0; i < 20; i++) {
    const box = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !cont) return null;
      const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, fully: a.y >= b.y + 1 && a.y + a.height <= b.y + b.height - 1 && a.width > 1 }; })()`);
    if (!box) return -1;
    if (box.fully) return i;
    await wheelAt(c, box.cx, box.cy, 0, 240, `${label}-wheel${i + 1}`, { settle: 130 });
  }
  return -1;
}

await runChrome(async ({ port }) => {
  const c = await openPage(port);
  try {
    await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
    await goto(c, PAGE);
    await installHooks(c);
    await installRecorder(c);
    await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 20000 });
    await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 25000 });
    await sleep(500);
    await clearModals(c, "boot");
    await ev(c, `window.__MOYU__.grant(1e12)`);
    await sleep(300);
    // 真实点击买齐 8 件家具
    await clickSelector(c, "#btn-team", "打开小队");
    await waitFor(c, `!document.getElementById("team").classList.contains("hidden")`, { timeoutMs: 4000 });
    await clickSelector(c, "#tab-decor", "切工位", { settle: 350 });
    const order = ["plant", "lamp", "rug", "fridge", "chair", "aquarium", "projector", "catbed"];
    for (const id of order) {
      const sel = `#team-body button[data-act="decor"][data-id="${id}"]`;
      await wheelUntilVisible(c, sel, "#team-body", `买 ${id}`);
      await clickSelector(c, sel, `买 ${id}`, { settle: 240, scrollIntoView: false });
      await sleep(80);
    }
    await clickSelector(c, "#team-close", "关小队", { settle: 200 });
    await waitFor(c, `document.getElementById("team").classList.contains("hidden")`, { timeoutMs: 3000 });
    await sleep(500);

    // 等一个"无丢梗/无巡逻横幅"的干净窗口
    let clean = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const st = await modalState(c);
      if (Object.values(st).some(Boolean)) { await clearModals(c, "wait-clean"); continue; }
      const rec = await recordFrame(c, { ms: 130 });
      const frame = rec.frame || [];
      const meme = frame.some((o) => o[0] === "t" && (/丢梗|戳它/.test(o[1])));
      const boss = frame.some((o) => o[0] === "r" && o[5] === "#b3413c");
      const leftover = frame.some((o) => o[0] === "t" && /连点|暴击|梗收了|偷点/.test(o[1]));
      const toast = await ev(c, `(() => { const el = document.getElementById("dom-toast"); return el ? getComputedStyle(el).opacity !== "0" : false; })()`);
      if (!meme && !boss && !leftover && !toast) { clean = { frame, meme, boss, leftover, toast }; break; }
      await sleep(300);
    }
    if (!clean) throw new Error("60s 内没有等到干净场景窗口");
    const ui = await uiMeasure(c);
    await shotScene(c, `${DIR}D01-main-clean-390.png`, "390干净主场景");
    out.clean = { ui, frame: clean.frame, waitedMs: Date.now() - t0, state: await stateSnapshot(c) };
    console.log(`390 干净场景已截（等待 ${Date.now() - t0}ms）canvas=${JSON.stringify(ui.canvas)}`);

    // 回合制老板答对：forceBoss 的 personality 固定 suspicious → 正确项 switch-screen
    await installBossObserver(c);
    for (let round = 1; round <= 2; round++) {
      await ev(c, `window.__MOYU__.forceBoss('choice')`);
      await waitFor(c, `!document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 10000, poll: 16 });
      await sleep(420);
      const bUi = await uiMeasure(c);
      await shotPanel(c, `${DIR}D0${round + 1}-boss-choice-390.png`, "boss-choice", `老板-选择#${round}`);
      const opt = bUi.bossOpts.find((o) => o.choice === "switch-screen") || bUi.bossOpts[1];
      const click = await clickSelector(c, `#boss-opts button[data-choice="switch-screen"]`, `老板答对#${round}`);
      await waitFor(c, `!!document.querySelector("#boss-opts .boss-result")`, { timeoutMs: 2500, poll: 8 });
      await shotPanel(c, `${DIR}D0${round + 3}-boss-result-390.png`, "boss-choice", `老板-结算#${round}`);
      await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 3000, poll: 10 });
      const obs = await readBossObserver(c);
      out.bossRounds.push({ round, clickOk: click.ok, opt, ...obs });
      console.log(`老板#${round}：结果「${obs.resultText}」可见 ${obs.visibleMs}ms 结算 ${obs.settleMs}ms picked=${obs.picked}`);
      await sleep(400);
      await clearModals(c, `after-boss-${round}`);
    }
    out.errors = { cdp: c.errors, page: (await readHooks(c)).errors };
    save();
  } finally {
    c.close();
  }
}, { timeoutMs: 180_000 });

out.finishedAt = new Date().toISOString();
save();
console.log("\n=== SUPP DONE ===");
console.log("shots:", shots.map((s) => s.file).join(", "));