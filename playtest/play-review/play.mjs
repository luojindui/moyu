// v1.0.5 试玩评审主脚本：全程真实输入（Input.dispatchMouseEvent）+ 边玩边截图
// 运行：node playtest/play-review/play.mjs
import { writeFileSync } from "node:fs";
import { runChrome } from "../lib/chrome.mjs";
import {
  openPage, setViewport, goto, ev, evSafe, waitFor, sleep,
  clickAt, touchTapAt, wheelAt, swipeAt, rectOf, hitTest, clickSelector,
  modalState, toastState, clearModals, screenshot, shotClean, shotPanel, shots,
  installHooks, readHooks, latencyStats, installRecorder, recordFrame, analyzeFrame,
  stateSnapshot, uiMeasure, MODALS, inputLog,
} from "./lib.mjs";

const DIR = new URL("./", import.meta.url).pathname;
const PAGE = "http://127.0.0.1:5173/";
const evd = { startedAt: new Date().toISOString(), page: PAGE, phases: [], errors: [], boss: {}, panels: {}, stability: {}, geo: {}, ui: {}, latency: {}, play: {}, version: {} };
const save = () => writeFileSync(`${DIR}evidence.json`, JSON.stringify({ ...evd, shots, inputLog }, null, 1));
const shot = (f) => `${DIR}${f}`;
const log = (...a) => console.log(...a);

async function phase(name, fn) {
  log(`\n=== ${name} ===`);
  const t = Date.now();
  try {
    const r = await fn();
    evd.phases.push({ name, ok: true, ms: Date.now() - t });
    return r;
  } catch (e) {
    console.error(`[FAIL] ${name}: ${e}`);
    evd.phases.push({ name, ok: false, ms: Date.now() - t, error: String(e).slice(0, 600) });
    evd.errors.push(`${name}: ${String(e).slice(0, 300)}`);
    return null;
  } finally {
    save();
  }
}

function isOpen(sel) {
  return `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const b = el.getBoundingClientRect(); return !el.classList.contains("hidden") && getComputedStyle(el).display !== "none" && b.height > 1; })()`;
}

/** 记录真实输入的可量化结果：每次点击前后 state 差 */
const tapInput = [];

async function bootPage(c) {
  await installHooks(c);
  await installRecorder(c);
  await waitFor(c, `!!window.__MOYU__`, { label: "__MOYU__" });
  await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0","worker-1","worker-2","worker-3"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 20000, label: "sprites" });
  await sleep(500);
}

await runChrome(
  async ({ port }) => {
    const c = await openPage(port);
    let newbieGeo = null;
    let workerRect = null;

    try {
      await setViewport(c, { w: 390, h: 844, dsf: 2, mobile: true });
      await goto(c, PAGE);
      await bootPage(c);
      evd.version.aboutVersion = await evSafe(c, `document.getElementById("about-version")?.textContent ?? ""`);
      evd.version.appVersion = await evSafe(c, `window.__MOYU__ ? "dev-hooks-present" : "no-hooks"`);
      const base = await clearModals(c, "boot");
      log(`启动模态清理：${JSON.stringify(base.actions)}  clean=${base.clean}`);

      /* ================= Phase 0：初始量测 + 干净首屏 ================= */
      await phase("P0 初始量测/首屏截图(390)", async () => {
        const ui = await uiMeasure(c);
        evd.ui.v390_newbie = ui;
        const frame = await recordFrame(c);
        newbieGeo = analyzeFrame(frame.frame, { ...ui.canvas, dsf: 2 });
        evd.geo.v390_newbie = newbieGeo;
        evd.stability.v390_newbie = await sampleStability(c, 2000);
        workerRect = newbieGeo?.worker;
        log(`canvas=${JSON.stringify(ui.canvas)} scale=${newbieGeo?.scale} groundY=${newbieGeo?.groundY}`);
        log(`worker=${JSON.stringify(newbieGeo?.worker)} desk=${JSON.stringify(newbieGeo?.desk)} pc=${JSON.stringify(newbieGeo?.pc)}`);
        await shotClean(c, shot("A01-main-newbie-390.png"), "390 首屏");
        log(`A01 截图完成；FAB=${JSON.stringify(ui.fabs.map((f) => [f.id, f.w, f.h]))}`);
      });

      /* ================= Phase 1：连戳 30 下（真实按下/抬起） ================= */
      await phase("P1 连戳30下+输入延迟", async () => {
        const st0 = await stateSnapshot(c);
        if (!workerRect) throw new Error("no workerRect");
        const w = workerRect;
        const tPage0 = await ev(c, `performance.now()`);
        const taps = [];
        for (let i = 0; i < 30; i++) {
          const fx = [0.5, 0.32, 0.68, 0.42, 0.58][i % 5];
          const fy = [0.55, 0.4, 0.62, 0.72, 0.48][i % 5];
          const x = +(w.x + w.w * fx).toFixed(1);
          const y = +(w.y + w.h * fy).toFixed(1);
          const rec = await clickAt(c, x, y, `戳屏幕#${i + 1}`, { settle: 0 });
          taps.push({ i: i + 1, x, y, dispatchMs: rec.dispatchMs });
          if (i === 11) {
            const hud = await ev(c, `(() => { const s = document.querySelector(".hud-sub"); const c = document.getElementById("hud-combo"); const r = document.getElementById("hud-rank");
              const b = s.getBoundingClientRect(); return { subW: b.width, overflow: s.scrollWidth > s.clientWidth + 1,
                comboText: c.textContent, comboHidden: c.classList.contains("hidden"), comboRect: (()=>{const x=c.getBoundingClientRect();return {x:x.x,y:x.y,w:x.width,h:x.height};})(),
                rankText: r.textContent, rankClipped: r.scrollWidth > r.clientWidth + 1 }; })()`);
            evd.play.hudDuringCombo = hud;
            await shotClean(c, shot("A02-main-tap-combo-390.png"), "390 连击中的 HUD/场景");
            const t = await ev(c, `window.__MOYU__.fxTexts()`);
            evd.play.fxTexts = t;
            log(`连击 HUD=${JSON.stringify(hud)}`);
          }
          await sleep(78);
        }
        const tPage1 = await ev(c, `performance.now()`);
        await sleep(120);
        const st1 = await stateSnapshot(c);
        const pr = await readHooks(c);
        evd.latency.taps390 = latencyStats({ ...pr, hudMuts: pr.hudMuts.filter((m) => m.t >= tPage0) });
        evd.play.tap390 = { taps: taps.length, totalClicksBefore: st0.totalClicks, totalClicksAfter: st1.totalClicks, deltaClicks: (st1.totalClicks - st0.totalClicks), pageElapsedMs: +(tPage1 - tPage0).toFixed(0), dispatchMsAvg: +(taps.reduce((a, b) => a + b.dispatchMs, 0) / taps.length).toFixed(2), dispatched: taps };
        tapInput.push(...taps);
        log(`戳 30 下：totalClicks ${st0.totalClicks} → ${st1.totalClicks}（+${st1.totalClicks - st0.totalClicks}）；输入延迟 ${JSON.stringify(evd.latency.taps390)}`);

        // 停手 800ms 后「今日摸鱼卡」自动弹出 → 真实点击「今天先不选」关掉
        await waitFor(c, isOpen("#cards"), { timeoutMs: 6000, label: "cards auto open" });
        const cardsSt = await modalState(c);
        evd.play.cardsAutoOpen = { openedAtMs: Date.now(), modals: cardsSt };
        const cardsInfo = await ev(c, `(() => ({ title: document.getElementById("cards-title").textContent,
          options: [...document.querySelectorAll("#cards-body .card")].map(e => ({ name: e.querySelector(".card-name").textContent, rarity: e.querySelector(".card-rarity").textContent, desc: e.querySelector(".card-desc").textContent })),
          skipRect: (()=>{const r=document.getElementById("cards-skip").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})(),
          panelRect: (()=>{const r=document.querySelector("#cards .cards-panel").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})() }))()`);
        evd.play.cardsInfo = cardsInfo;
        await shotPanel(c, shot("A03-panel-cards-390.png"), "cards", "今日摸鱼卡（自动弹出）");
        const skip = await clickSelector(c, "#cards-skip", "今天先不选（真实点击）", { settle: 260 });
        await waitFor(c, `document.getElementById("cards").classList.contains("hidden")`, { timeoutMs: 3000, label: "cards closed" });
        evd.play.cardsSkip = { ...skip, closed: true };
        log(`摸鱼卡：${cardsInfo.options.length} 张可选，已真实点击「今天先不选」关闭`);
      });

      /* ================= Phase 2：买 3 次升级（真实点击商店卡） ================= */
      await phase("P2 购买3次升级", async () => {
        await ev(c, `window.__MOYU__.grant(1e12)`);
        await sleep(400);
        const ui = await uiMeasure(c);
        evd.ui.v390_afterGrant = { shopCards: ui.shopCards, shop: ui.shop, cardHeightSet: ui.cardHeightSet };
        const before = await stateSnapshot(c);
        const bought = [];
        for (const id of ["coffee", "phone", "water"]) {
          const sel = `#shop-cards .shop-card[data-upgrade="${id}"]`;
          const r = await rectOf(c, sel);
          if (!r) throw new Error(`商店卡不存在 ${id}`);
          const rec = await clickSelector(c, sel, `买升级 ${id}（真实点击）`, { settle: 320 });
          const after = await stateSnapshot(c);
          bought.push({ id, level: after.levels?.[id] ?? null, moyuBefore: before.moyu, moyuAfter: after.moyu, hitOk: rec.ok, rect: r });
          log(`买 ${id}: level=${after.levels?.[id]} 点击命中=${rec.ok}`);
          await sleep(80);
        }
        const st = await stateSnapshot(c);
        evd.play.buy3 = { bought, levels: st.levels, moyuBefore: before.moyu, moyuAfter: st.moyu };
        await shotClean(c, shot("A04-main-after-3upgrades-390.png"), "390 买完 3 次升级");
        const ui2 = await uiMeasure(c);
        evd.stability.v390_afterBuy = await sampleStability(c, 1600);
        evd.ui.v390_afterBuy = { shop: ui2.shop, cardHeightSet: ui2.cardHeightSet, hud: ui2.hud, canvas: ui2.canvas };
        log(`升级后 levels=${JSON.stringify(st.levels)} 卡片高度集合=${JSON.stringify(ui2.cardHeightSet)}`);
      });

      /* ================= Phase 3：4 个入口面板（真实点击开关） ================= */
      await phase("P3a 摸鱼站面板", async () => {
        const t0 = await ev(c, `performance.now()`);
        await clickSelector(c, "#btn-arcade", "打开摸鱼站", { settle: 0 });
        await waitFor(c, isOpen("#arcade"), { timeoutMs: 4000, label: "arcade open" });
        const t1 = await ev(c, `performance.now()`);
        const ui = await uiMeasure(c);
        evd.ui.v390_arcade = { rect: ui.modalRects.arcade, canvas: ui.canvas };
        await shotPanel(c, shot("A05-panel-arcade-390.png"), "arcade", "摸鱼站面板");
        const closeRect = await ev(c, `(() => { const b = document.getElementById("arcade-close").getBoundingClientRect(); return {w:b.width,h:b.height,x:b.x,y:b.y}; })()`);
        const t2 = await ev(c, `performance.now()`);
        await clickSelector(c, "#arcade-close", "关闭摸鱼站", { settle: 0 });
        await waitFor(c, `document.getElementById("arcade").classList.contains("hidden")`, { timeoutMs: 4000, label: "arcade closed" });
        const t3 = await ev(c, `performance.now()`);
        evd.panels.arcade = { openMs: +(t1 - t0).toFixed(1), closeMs: +(t3 - t2).toFixed(1), closeBtn: closeRect, panelRect: ui.modalRects.arcade };
        log(`摸鱼站 开=${evd.panels.arcade.openMs}ms 关=${evd.panels.arcade.closeMs}ms 关闭按钮=${JSON.stringify(closeRect)}`);
      });

      await phase("P3b 摸鱼小队+买齐8件家具", async () => {
        const t0 = await ev(c, `performance.now()`);
        await clickSelector(c, "#btn-team", "打开摸鱼小队", { settle: 0 });
        await waitFor(c, isOpen("#team"), { timeoutMs: 4000, label: "team open" });
        const t1 = await ev(c, `performance.now()`);
        let ui = await uiMeasure(c);
        await shotPanel(c, shot("A06-panel-team-colleagues-390.png"), "team", "小队-同事页");
        const tab = await clickSelector(c, "#tab-decor", "切到工位页", { settle: 420 });
        await shotPanel(c, shot("A07-panel-team-decor-390.png"), "team", "小队-工位页(未买)");
        ui = await uiMeasure(c);
        evd.ui.v390_teamDecor = { rect: ui.modalRects.team, body: await ev(c, `(() => { const b = document.getElementById("team-body").getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height,scrollH:document.getElementById("team-body").scrollHeight}; })()`) };
        // 买齐 8 件家具：每件都先滚到可视区再用真实点击点价格按钮
        const bought = [];
        for (const id of ["plant", "lamp", "rug", "fridge", "chair", "aquarium", "projector", "catbed"]) {
          const sel = `#team-body button[data-act="decor"][data-id="${id}"]`;
          const res = await scrollAndClick(c, sel, "#team-body", `买家具 ${id}`);
          if (!res) {
            // 已经买过（按钮消失）则查 state
            const st = await stateSnapshot(c);
            bought.push({ id, ok: st.decor.includes(id), note: "button-missing" });
            continue;
          }
          await sleep(220);
          const st = await stateSnapshot(c);
          bought.push({ id, ok: st.decor.includes(id), hitOk: res.ok, rect: res.rect, scrolls: res.scrolls });
          log(`家具 ${id}: owned=${st.decor.includes(id)} 点击命中=${res.ok} 滚动${res.scrolls}次`);
        }
        await sleep(300);
        const st = await stateSnapshot(c);
        evd.play.decor = { bought, owned: st.decor, all8: st.decor.length >= 8, moyu: st.moyu };
        await shotPanel(c, shot("A08-panel-team-decor-all8-390.png"), "team", "小队-工位页(买齐8件)");
        const t2 = await ev(c, `performance.now()`);
        await clickSelector(c, "#team-close", "关闭摸鱼小队", { settle: 0 });
        await waitFor(c, `document.getElementById("team").classList.contains("hidden")`, { timeoutMs: 4000, label: "team closed" });
        const t3 = await ev(c, `performance.now()`);
        evd.panels.team = { openMs: +(t1 - t0).toFixed(1), closeMs: +(t3 - t2).toFixed(1), tabs: tab.ok, body: evd.ui.v390_teamDecor.body };
        log(`小队 开=${evd.panels.team.openMs}ms 关=${evd.panels.team.closeMs}ms；家具 ${st.decor.length}/8`);
      });

      await phase("P3c 日报面板", async () => {
        const t0 = await ev(c, `performance.now()`);
        await clickSelector(c, "#btn-journal", "打开日报", { settle: 0 });
        await waitFor(c, isOpen("#journal"), { timeoutMs: 4000, label: "journal open" });
        const t1 = await ev(c, `performance.now()`);
        evd.version.aboutVersion = await evSafe(c, `document.getElementById("about-version")?.textContent ?? ""`);
        const ui = await uiMeasure(c);
        evd.ui.v390_journal = { rect: ui.modalRects.journal, panel: await ev(c, `(() => { const b = document.querySelector("#journal .journal-panel").getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height,scrollH:document.querySelector("#journal .journal-panel").scrollHeight}; })()`) };
        await shotPanel(c, shot("A09-panel-journal-390.png"), "journal", "日报/图鉴");
        const t2 = await ev(c, `performance.now()`);
        await clickSelector(c, "#journal-close", "关闭日报", { settle: 0 });
        await waitFor(c, `document.getElementById("journal").classList.contains("hidden")`, { timeoutMs: 4000, label: "journal closed" });
        const t3 = await ev(c, `performance.now()`);
        await sleep(250);
        evd.panels.journal = { openMs: +(t1 - t0).toFixed(1), closeMs: +(t3 - t2).toFixed(1) };
        log(`日报 开=${evd.panels.journal.openMs}ms 关=${evd.panels.journal.closeMs}ms；版本=${evd.version.aboutVersion}`);
        await shotClean(c, shot("A10-main-decorated-390.png"), "390 装修完成主画面");
      });

      /* ================= Phase 4：回合制老板（真实点击选项 + 超时测量） ================= */
      await phase("P4a 老板choice-真实点击", async () => {
        const before = await stateSnapshot(c);
        const t0 = await ev(c, `performance.now()`);
        await ev(c, `window.__MOYU__.forceBoss('choice')`);
        await waitFor(c, isOpen("#boss-choice"), { timeoutMs: 8000, label: "boss open", poll: 16 });
        const tShow = await ev(c, `performance.now()`);
        await sleep(300);
        const info = await ev(c, `(() => { const q=(s)=>document.querySelector(s); const r=(el)=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};};
          return { tell: q("#boss-tell").textContent,
            opts: [...document.querySelectorAll("#boss-opts button")].map(b => ({ choice: b.dataset.choice, label: b.textContent, rect: r(b) })),
            timerW: q("#boss-timer i")?.style.width, box: r(q("#boss-choice .boss-box")), panel: r(q("#boss-choice")) }; })()`);
        evd.boss.choice = { tell: info.tell, opts: info.opts, box: info.box, timerAt300ms: info.timerW, showDelayMs: +(tShow - t0).toFixed(1) };
        await shotPanel(c, shot("A11-panel-boss-choice-390.png"), "boss-choice", "回合制老板-弹层");
        const timerEarly = await ev(c, `document.getElementById("boss-timer").querySelector("i").style.width`);
        // 真实点击正确选项（forceBoss 把性格设为 suspicious → 正确答案 switch-screen）
        const clickRec = await clickSelector(c, `#boss-opts button[data-choice="switch-screen"]`, "老板选「切到工作界面」（真实点击）", { settle: 0 });
        const tPick = await ev(c, `performance.now()`);
        const resultNow = await evSafe(c, `({ picked: document.querySelector("#boss-opts button.picked")?.dataset.choice ?? null, result: document.querySelector("#boss-opts .boss-result")?.textContent ?? null, hidden: document.getElementById("boss-choice").classList.contains("hidden") })`);
        await shotPanel(c, shot("A12-panel-boss-result-390.png"), "boss-choice", "老板-选择结果");
        await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 4000, label: "boss hide" });
        const tHide = await ev(c, `performance.now()`);
        const after = await stateSnapshot(c);
        evd.boss.choice = { ...evd.boss.choice, timerAt700ms: timerEarly, picked: clickRec, pickedAtMs: +(tPick - tShow).toFixed(1), result: resultNow, hideAfterPickMs: +(tHide - tPick).toFixed(1), readAndDecideMs: +(tPick - tShow).toFixed(1), moyuBefore: before.moyu, moyuAfter: after.moyu, surviveStreakAfter: after.surviveStreak, hitOk: clickRec.ok };
        log(`老板(choice)：弹层延迟=${evd.boss.choice.showDelayMs}ms 点击时刻=+${evd.boss.choice.readAndDecideMs}ms 结果=${JSON.stringify(resultNow)} 选项=${JSON.stringify(info.opts.map((o) => [o.choice, o.rect.h]))}`);
        await sleep(300);
        await shotClean(c, shot("A13-main-after-boss-390.png"), "390 老板结算后");
      });

      await phase("P4b 老板choice-5秒窗口超时实测", async () => {
        const before = await stateSnapshot(c);
        await ev(c, `window.__MOYU__.forceBoss('choice')`);
        await waitFor(c, isOpen("#boss-choice"), { timeoutMs: 8000, label: "boss open2", poll: 16 });
        const tShow = await ev(c, `performance.now()`);
        await sleep(2300);
        const mid = await ev(c, `({ timerW: document.getElementById("boss-timer").querySelector("i").style.width, tell: document.getElementById("boss-tell").textContent })`);
        await shotPanel(c, shot("A14-panel-boss-timeout-390.png"), "boss-choice", "老板-窗口剩余约2.5s");
        await waitFor(c, `document.getElementById("boss-choice").classList.contains("hidden")`, { timeoutMs: 10000, label: "boss timeout hide" });
        const tHide = await ev(c, `performance.now()`);
        const after = await stateSnapshot(c);
        evd.boss.timeout = { windowMs: +(tHide - tShow).toFixed(1), midTimerAt2300ms: mid.timerW, tell: mid.tell, moyuBefore: before.moyu, moyuAfter: after.moyu, surviveStreakAfter: after.surviveStreak, notCaught: after.surviveStreak === before.surviveStreak };
        log(`老板超时：窗口 ${evd.boss.timeout.windowMs}ms（2300ms 时倒计时条=${mid.timerW}）`);
        await sleep(300);
        await shotClean(c, shot("A15-main-after-boss-timeout-390.png"), "390 老板超时后");
      });

      /* ================= Phase 5：欢迎回来（离线面板，真实点击） ================= */
      await phase("P5 离线欢迎面板", async () => {
        await ev(c, `window.__MOYU__.saveNow()`);
        await ev(c, `window.__MOYU__.rewindSave(3600)`);
        await goto(c, PAGE);
        await waitFor(c, `!!window.__MOYU__`, { timeoutMs: 15000, label: "reload __MOYU__" });
        await waitFor(c, `(() => { const a = window.__MOYU__.assets || {}; return ["computer","cooler","worker-0"].every(k => a[k] === "loaded" || a[k] === "error"); })()`, { timeoutMs: 20000, label: "reload sprites" });
        await installHooks(c);
        await installRecorder(c);
        await sleep(500);
        const open = await modalState(c);
        if (open.welcome) {
          await waitFor(c, isOpen("#welcome"), { timeoutMs: 3000, label: "welcome visible" });
          const info = await ev(c, `({ text: document.querySelector("#welcome .welcome-panel").innerText, okRect: (()=>{const b=document.getElementById("welcome-ok").getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};})(), panel: (()=>{const b=document.querySelector("#welcome .welcome-panel").getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};})() })`);
          evd.play.welcome = info;
          await shotPanel(c, shot("A16-panel-welcome-390.png"), "welcome", "欢迎回来（离线收益）");
          const rec = await clickSelector(c, "#welcome-ok", "继续摸鱼（真实点击）", { settle: 300 });
          await waitFor(c, `document.getElementById("welcome").classList.contains("hidden")`, { timeoutMs: 3000, label: "welcome closed" });
          evd.play.welcome.click = { ok: rec.ok, closed: true };
          log(`欢迎面板：已打开并真实点击关闭。文本=${String(info.text).replace(/\n/g, " | ").slice(0, 120)}`);
        } else {
          evd.play.welcome = { opened: false, modalState: open };
          log(`欢迎面板未出现（可能离线收益=0），模态=${JSON.stringify(open)}`);
        }
        await clearModals(c, "after-reload");
        await sleep(600);
        const ui = await uiMeasure(c);
        evd.ui.v390_afterReload = ui;
        await shotClean(c, shot("A17-main-decorated-after-reload-390.png"), "390 重载后(装修保存)");
        const st = await stateSnapshot(c);
        evd.play.afterReload = { decor: st.decor, levels: st.levels, totalClicks: st.totalClicks };
        log(`重载后：decor=${st.decor.length}/8 levels=${JSON.stringify(st.levels)}`);
      });

      /* ================= Phase 6：375×667 小屏 ================= */
      await phase("P6 375x667 小屏试玩+截图", async () => {
        await setViewport(c, { w: 375, h: 667, dsf: 2, mobile: true });
        await sleep(1000);
        await clearModals(c, "375");
        const ui = await uiMeasure(c);
        evd.ui.v375 = ui;
        const frame = await recordFrame(c);
        evd.geo.v375 = analyzeFrame(frame.frame, { ...ui.canvas, dsf: 2 });
        evd.stability.v375 = await sampleStability(c, 1600);
        await shotClean(c, shot("B01-main-375.png"), "375 主画面");
        // 真实戳 5 下 + 真实开关面板，证明小屏可玩
        const st0 = await stateSnapshot(c);
        const canvas = ui.canvas;
        for (let i = 0; i < 5; i++) {
          await clickAt(c, canvas.x + canvas.w * (0.45 + i * 0.02), canvas.y + canvas.h * (0.55 + i * 0.01), `375戳#${i + 1}`, { settle: 0 });
          await sleep(90);
        }
        await sleep(120);
        const st1 = await stateSnapshot(c);
        const t0 = await ev(c, `performance.now()`);
        await clickSelector(c, "#btn-arcade", "375打开摸鱼站", { settle: 0 });
        await waitFor(c, isOpen("#arcade"), { timeoutMs: 4000, label: "375 arcade open" });
        const t1 = await ev(c, `performance.now()`);
        const uiA = await uiMeasure(c);
        evd.ui.v375_arcade = { rect: uiA.modalRects.arcade };
        await shotPanel(c, shot("B02-panel-arcade-375.png"), "arcade", "375 摸鱼站");
        const t2 = await ev(c, `performance.now()`);
        await clickSelector(c, "#arcade-close", "375关闭摸鱼站", { settle: 0 });
        await waitFor(c, `document.getElementById("arcade").classList.contains("hidden")`, { timeoutMs: 4000, label: "375 arcade closed" });
        const t3 = await ev(c, `performance.now()`);
        evd.panels.arcade375 = { openMs: +(t1 - t0).toFixed(1), closeMs: +(t3 - t2).toFixed(1) };
        evd.play.tap375 = { taps: 5, totalClicksBefore: st0.totalClicks, totalClicksAfter: st1.totalClicks, delta: st1.totalClicks - st0.totalClicks };
        log(`375：canvas=${JSON.stringify(ui.canvas)} scale=${evd.geo.v375?.scale} groundY=${evd.geo.v375?.groundY} FAB=${JSON.stringify(ui.fabs.map((f) => [f.id, f.w, f.h, f.x, f.y]))}`);
        log(`375 戳5下 delta=${evd.play.tap375.delta}，面板开=${evd.panels.arcade375.openMs}ms`);
        await shotClean(c, shot("B03-main-375-after.png"), "375 操作后主画面");
      });

      /* ================= Phase 7：1280×800 桌面横屏 ================= */
      await phase("P7 1280x800 桌面试玩+截图", async () => {
        await setViewport(c, { w: 1280, h: 800, dsf: 2, mobile: false });
        await sleep(1100);
        await clearModals(c, "1280");
        const ui = await uiMeasure(c);
        evd.ui.v1280 = ui;
        const frame = await recordFrame(c);
        evd.geo.v1280 = analyzeFrame(frame.frame, { ...ui.canvas, dsf: 2 });
        evd.stability.v1280 = await sampleStability(c, 1600);
        await shotClean(c, shot("C01-main-1280.png"), "1280 主画面");
        const st0 = await stateSnapshot(c);
        const canvas = ui.canvas;
        for (let i = 0; i < 5; i++) {
          await clickAt(c, canvas.x + canvas.w * (0.48 + i * 0.015), canvas.y + canvas.h * (0.5 + i * 0.02), `1280戳#${i + 1}`, { settle: 0 });
          await sleep(90);
        }
        await sleep(120);
        const st1 = await stateSnapshot(c);
        const t0 = await ev(c, `performance.now()`);
        await clickSelector(c, "#btn-journal", "1280打开日报", { settle: 0 });
        await waitFor(c, isOpen("#journal"), { timeoutMs: 4000, label: "1280 journal open" });
        const t1 = await ev(c, `performance.now()`);
        const uiJ = await uiMeasure(c);
        evd.ui.v1280_journal = { rect: uiJ.modalRects.journal, fab: uiJ.fabs.map((f) => [f.id, f.w, f.h]) };
        await shotPanel(c, shot("C02-panel-journal-1280.png"), "journal", "1280 日报");
        const t2 = await ev(c, `performance.now()`);
        await clickSelector(c, "#journal-close", "1280关闭日报", { settle: 0 });
        await waitFor(c, `document.getElementById("journal").classList.contains("hidden")`, { timeoutMs: 4000, label: "1280 journal closed" });
        const t3 = await ev(c, `performance.now()`);
        evd.panels.journal1280 = { openMs: +(t1 - t0).toFixed(1), closeMs: +(t3 - t2).toFixed(1) };
        evd.play.tap1280 = { taps: 5, totalClicksBefore: st0.totalClicks, totalClicksAfter: st1.totalClicks, delta: st1.totalClicks - st0.totalClicks };
        evd.play.rotateHint = await evSafe(c, `(() => { const el = document.getElementById("rotate-hint"); if (!el) return null; const cs = getComputedStyle(el); const b = el.getBoundingClientRect(); return { display: cs.display, visible: cs.display !== "none" && b.height > 1, text: el.textContent, rect: { x: b.x, y: b.y, w: b.width, h: b.height } }; })()`);
        log(`1280：canvas=${JSON.stringify(ui.canvas)} app=${JSON.stringify(ui.app)} scale=${evd.geo.v1280?.scale} FAB右缘=${JSON.stringify(ui.fabs.map((f) => [f.id, f.x + f.w, f.y]))} app右缘=${(ui.app.x + ui.app.w).toFixed(1)}`);
        log(`1280 戳5下 delta=${evd.play.tap1280.delta}，面板开=${evd.panels.journal1280.openMs}ms，rotateHint=${JSON.stringify(evd.play.rotateHint)}`);
        await shotClean(c, shot("C03-main-1280-after.png"), "1280 操作后主画面");
      });

      /* ================= Phase 8：dsf=1 像素分析截图（390/1280） ================= */
      await phase("P8 像素网格截图(dsf=1)", async () => {
        await setViewport(c, { w: 390, h: 844, dsf: 1, mobile: true });
        await sleep(1000);
        await clearModals(c, "pixel390");
        const ui = await uiMeasure(c);
        evd.ui.v390_dsf1 = ui;
        const frame = await recordFrame(c);
        evd.geo.v390_dsf1 = analyzeFrame(frame.frame, { ...ui.canvas, dsf: 1 });
        await shotClean(c, shot("D01-pixel-390-dsf1.png"), "390 dsf=1 像素分析");
        await setViewport(c, { w: 1280, h: 800, dsf: 1, mobile: false });
        await sleep(1000);
        await clearModals(c, "pixel1280");
        const ui2 = await uiMeasure(c);
        evd.ui.v1280_dsf1 = ui2;
        const frame2 = await recordFrame(c);
        evd.geo.v1280_dsf1 = analyzeFrame(frame2.frame, { ...ui2.canvas, dsf: 1 });
        await shotClean(c, shot("D02-pixel-1280-dsf1.png"), "1280 dsf=1 像素分析");
        log(`像素截图完成 dsf1：390 canvas=${JSON.stringify(ui.canvas)} / 1280 canvas=${JSON.stringify(ui2.canvas)}`);
      });

      /* ================= 收尾：错误/统计 ================= */
      evd.errors.push(...(c.errors || []).map((e) => `runtime: ${String(e).slice(0, 200)}`));
      evd.play.tapInput = tapInput;
      evd.play.modalAssertion = { rule: "所有场景截图前后均断言 6 个模态全部 hidden；面板截图为评审对象本身，断言仅目标面板可见", shots: shots.length, dirty: shots.filter((s) => s.attempt > 1).length };
      log(`\n完成：场景/面板截图 ${shots.length} 张，输入事件 ${inputLog.length} 次（全部真实 Input 事件），错误 ${evd.errors.length}`);
    } finally {
      save();
      try { c.close(); } catch { /* ignore */ }
    }
  },
  { timeoutMs: 420_000 },
);

async function sampleStability(c, ms = 2000, step = 120) {
  const out = [];
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await ev(c, `(() => { const cv=document.getElementById("stage"); const b=cv.getBoundingClientRect();
      const h=document.getElementById("hud").getBoundingClientRect(); const sh=document.getElementById("shop").getBoundingClientRect();
      const c=document.getElementById("hud-combo"); const cr=c.getBoundingClientRect();
      return { canvasY:+b.y.toFixed(1), canvasH:+b.height.toFixed(1), hudH:+h.height.toFixed(1), shopH:+sh.height.toFixed(1), shopY:+sh.y.toFixed(1), comboW:+cr.width.toFixed(1), comboT:+c.textContent }; })()`);
    out.push(s);
    await sleep(step);
  }
  const uniq = (key) => [...new Set(out.map((o) => o[key]))];
  return { samples: out.length, canvasY: uniq("canvasY"), canvasH: uniq("canvasH"), hudH: uniq("hudH"), shopH: uniq("shopH"), canvasJumps: uniq("canvasY").length + uniq("canvasH").length - 2 };
}

/** 面板内滚动（真实滚轮）直到目标按钮完全可见，再真实点击 */
async function scrollAndClick(c, sel, containerSel, label) {
  const exists = await ev(c, `!!document.querySelector(${JSON.stringify(sel)})`);
  if (!exists) return null;
  for (let i = 0; i < 14; i++) {
    const box = await ev(c, `(() => {
      const el = document.querySelector(${JSON.stringify(sel)}); const cont = document.querySelector(${JSON.stringify(containerSel)});
      if (!el || !cont) return null; const a = el.getBoundingClientRect(); const b = cont.getBoundingClientRect();
      return { ex:a.x, ey:a.y, ew:a.width, eh:a.height, cx:b.x, cy:b.y, cw:b.width, ch:b.height,
        fully: a.y >= b.y - 1 && a.y + a.height <= b.y + b.height + 1 && a.width > 1 }; })()`);
    if (!box) return null;
    if (box.fully) {
      const rec = await clickSelector(c, sel, label, { settle: 0 });
      rec.scrolls = i;
      return rec;
    }
    const wx = Math.min(box.cx + box.cw / 2, 380);
    const wy = box.cy + box.ch / 2;
    await wheelAt(c, wx, wy, 0, 260, `${label}-scroll#${i + 1}`);
    await sleep(140);
  }
  // 兜底：直接点（若已被渲染出可视区）
  const rec = await clickSelector(c, sel, label, { settle: 0, requireHit: false });
  rec.scrolls = 14;
  return rec;
}