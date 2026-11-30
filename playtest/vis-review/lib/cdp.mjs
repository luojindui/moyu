// 视觉评审用的 CDP 小工具：视口切换 / 截图 / 点击 / 等待。
// Chrome 生命周期统一交给 playtest/lib/chrome.mjs 的 runChrome，禁止自己 spawn。
import { writeFileSync } from "node:fs";
import { connect, sleep } from "../../lib/chrome.mjs";

export { sleep };

export async function openPage(port) {
  const c = await connect(port);
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  await c.send("DOM.enable");
  return c;
}

export async function setViewport(c, { w, h, dsf = 2, mobile = true }) {
  await c.send("Emulation.setDeviceMetricsOverride", {
    width: w,
    height: h,
    deviceScaleFactor: dsf,
    mobile,
    screenWidth: w,
    screenHeight: h,
    screenOrientation: { type: "portraitPrimary", angle: 0 },
  });
  await c.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: 5 });
}

export async function goto(c, url) {
  await c.send("Page.navigate", { url });
  // 等 load + 场景首帧
  for (let i = 0; i < 200; i++) {
    const r = await c.ev(`document.readyState === "complete" && !!document.getElementById("stage-wrap")`);
    if (r === true) break;
    await sleep(50);
  }
}

export async function ev(c, expr) {
  const r = await c.ev(expr);
  if (r && typeof r === "object" && "__err" in r) {
    throw new Error(`eval failed: ${r.__err}\n---\n${expr.slice(0, 400)}`);
  }
  return r;
}

export async function waitFor(c, expr, { timeoutMs = 15000, label = expr } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    let r;
    try {
      r = await c.ev(expr);
    } catch {
      r = false;
    }
    if (r === true) return true;
    await sleep(80);
  }
  throw new Error(`waitFor timeout: ${label}`);
}

export async function shot(c, file, clip) {
  const params = { format: "png", fromSurface: true, captureBeyondViewport: false };
  if (clip) params.clip = { ...clip, scale: clip.scale ?? 1 };
  const { data } = await c.send("Page.captureScreenshot", params);
  writeFileSync(file, Buffer.from(data, "base64"));
  return file;
}

/** 物理点击（走真实输入，才会触发 canvas pointerdown 的 clientX/Y） */
export async function tap(c, x, y) {
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, pointerType: "mouse" });
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, pointerType: "mouse" });
}

/** DOM 点击（面板类按钮用它最稳） */
export async function jsClick(c, selector) {
  return ev(
    c,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return "missing"; el.click(); return "ok"; })()`,
  );
}

export async function rectOf(c, selector) {
  return ev(
    c,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`,
  );
}

/** 场景测量：画布尺寸 + 复算 scene.resize 的 scale 与 layout（与 src/render/scene.ts 同式） */
export async function sceneInfo(c) {
  return ev(
    c,
    `(() => {
      const cv = document.getElementById("stage");
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = r.width, h = r.height;
      const byWidth = Math.round(w / 130);
      const byHeight = Math.floor(h / 124);
      const scale = Math.max(2, Math.min(6, Math.min(byWidth, byHeight)));
      const vw = w / scale, vh = h / scale;
      const groundY = vh - 4.2 * 16;
      return {
        canvas: { x: r.x, y: r.y, w, h, cssW: cv.width, cssH: cv.height },
        dpr, byWidth, byHeight, scale,
        vw, vh, groundY, shortView: groundY < 90,
        hudH: document.getElementById("hud").getBoundingClientRect().height,
        shopH: document.getElementById("shop").getBoundingClientRect().height,
        appW: document.getElementById("app").getBoundingClientRect().width,
      };
    })()`,
  );
}