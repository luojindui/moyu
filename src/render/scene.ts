import { SpriteGrid } from "./sprites";
import { Fx } from "./fx";
import type { EventState } from "../engine/events";
import { bossLine } from "../engine/story";
import {
  MEME_REWARD_CLICKS,
  BOSS_TYPE_TARGET,
  BOSS_BLITZ_TARGET,
  type BossVariant,
} from "../engine/events";

/** 场景精灵的行列映射（视觉定稿前可一键调整） */
/**
 * 工位比例常量（用户反馈：桌子太大、人物/电脑太小 → 已调窄桌子、放大角色与显示器）
 * 单位 u = 16 虚拟像素。改动这些数值请同步视觉验收。
 */
export const SCENE_METRICS = {
  /** 桌子宽度（原 4.2u） */
  deskWidthU: 3.4,
  /** 人物边长（原 1u） */
  workerSizeU: 1.6,
  /** 显示器边长（原 1u） */
  pcSizeU: 1.3,
  /** 显示器相对桌子中心的横向偏移（右侧留出人物脸部空间） */
  pcOffsetU: 0.85,
  /** 饮水机边长（原 1u，用户反馈太小；与冰箱 2.05u 等高，符合真实比例） */
  coolerSizeU: 1.8,
  /** 桌板厚度（u） */
  deskTopThicknessU: 0.26,
  /** 人物底边压进桌沿多少 u（必须 > 桌板厚度，否则腿露在桌面上＝"站在桌子上"） */
  workerSeatOverlapU: 0.16, // 必须 < 桌板厚度 0.26：底边藏在桌板内，超出就会把脚露到桌下
} as const;

/**
 * 精灵按 16px 整数倍吸附后的实际绘制高度（虚拟像素，和 u 同网格）。
 * SpriteGrid.draw 会把目标边长吸附到 16 的整数倍；定位时用这个真实高度做“底边锚定”，
 * 否则“名义高度-实际高度”的差值会露在目标线外（曾导致人物脚/饮水机悬空）。
 */
export function snappedSpriteHeightU(sizeU: number, scale: number): number {
  const k = Math.max(1, Math.round((sizeU * 16 * scale) / 16));
  return (16 * k) / scale;
}

export const SPRITE_MAP = {
  worker: { typingRow: 2, drinkingRow: 5, walkRow: 0 },
  computer: { screenRow: 0 },
  cooler: { row: 0 },
};

const TYPING_FPS = 7;
const SCREEN_FPS = 2;
const COOLER_FPS = 3;
const DRINK_EVERY = 14; // 平均每 14 秒切到喝水动画（原 22s，多数时间看不到）
const DRINK_FOR = 2.5;

export interface SceneSprites {
  worker?: SpriteGrid;
  /** 4 套职员配色（章节视觉变化，零新美术） */
  workers?: SpriteGrid[];
  computer?: SpriteGrid;
  cooler?: SpriteGrid;
}

/**
 * 像素办公场景。坐标系：全部使用"虚拟像素"（16 单位网格），
 * SpriteGrid.draw 负责乘 scale；纯 canvas 矩形在此处乘 scale。
 */
export class Scene {
  private t = 0;
  private nextDrink = DRINK_EVERY;
  private drinkUntil = -1;
  private workerCol = 0;
  private screenCol = 0;
  private coolerCol = 0;
  readonly fx = new Fx();
  scale = 4;
  w = 0; // CSS 像素
  h = 0;
  /** 随机事件状态（由 main 挂载；场景只读渲染） */
  events: EventState | null = null;
  /** 当前事件时钟（游戏秒） */
  gameTime = 0;
  /** 当前职员配色索引（由章节驱动） */
  palette = 0;
  /** 公告板便签文本（章节驱动） */
  note = "";
  /** 已购工位家具 id（批次 3：看得见的成长） */
  decor: string[] = [];
  /** 是否显示"点这里"的跳动提示（新手期/少点击时） */
  showTapHint = true;
  /** 累计摸鱼值达标后隐藏新手引导字 */
  hideHint = false;
  /** 丢梗目标位置（虚拟坐标），由 main 设置 */
  memePos = { x: 0, y: 0 };

  constructor(public sprites: SceneSprites = {}) {}

  resize(cssW: number, cssH: number): void {
    this.w = cssW;
    this.h = cssH;
    // 宽高双重约束：工位场景至少需要 ~124 虚拟单位高，否则横屏/桌面会裁掉角色
    const byWidth = Math.round(cssW / 130);
    const byHeight = Math.floor(cssH / 124);
    this.scale = Math.max(2, Math.min(6, Math.min(byWidth, byHeight)));
  }

  update(dt: number): void {
    this.t += dt;
    const { worker, computer, cooler } = this.sprites;
    if (worker) {
      // 帧 0 与帧 2 内容相同，直接跳过 → 避免循环时"顿一下"
      const seq = [0, 1, 3];
      this.workerCol = seq[Math.floor(this.t * TYPING_FPS) % seq.length]!;
    }
    if (computer) this.screenCol = Math.floor(this.t * SCREEN_FPS) % computer.cols;
    if (cooler) this.coolerCol = Math.floor(this.t * COOLER_FPS) % cooler.cols;
    if (this.drinkUntil < 0 && this.t >= this.nextDrink) {
      this.drinkUntil = this.t + DRINK_FOR;
      this.nextDrink = this.t + DRINK_EVERY + Math.random() * 6;
    } else if (this.drinkUntil >= 0 && this.t >= this.drinkUntil) {
      this.drinkUntil = -1;
    }
    this.fx.update(dt);
  }

  isDrinking(): boolean {
    return this.drinkUntil >= 0;
  }

  /** 虚拟坐标系下的布局（16 单位网格） */
  private layout() {
    const vw = this.w / this.scale;
    const vh = this.h / this.scale;
    // 地面高度自适应：短屏（375×667 / 桌面横屏）地板不再固定占 4.2u，否则墙面被压扁、场景挤成一团
    const groundY = vh - Math.min(4.2 * 16, vh * 0.30);
    const deskX = vw / 2 - 2.2 * 16;
    const deskY = groundY - 1.9 * 16;
    return { vw, vh, groundY, deskX, deskY };
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const s = this.scale;
    const { vw, vh, groundY } = this.layout();
    const u = 16;
    // 矩形取整到整数设备像素：避免小数坐标产生的 1px 抗锯齿半色边与细缝
    const R = (x: number, y: number, w: number, h: number, color: string): void => {
      const x0 = Math.round(x * s);
      const y0 = Math.round(y * s);
      const x1 = Math.round((x + w) * s);
      const y1 = Math.round((y + h) * s);
      ctx.fillStyle = color;
      ctx.fillRect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    };

    // 矮屏判定（按墙高）：窗户/墙饰/台灯/鱼缸共用同一判定
    const shortView = groundY < 7 * 16;

    // ================= 背景 =================
    // 墙面 + 竖条纹 + 护墙板
    R(0, 0, vw, groundY, "#454c6e");
    ctx.globalAlpha = 0.05;
    for (let x = 0; x < vw; x += u * 2) R(x, 0, u, groundY, "#ffffff");
    ctx.globalAlpha = 1;
    R(0, groundY - 3.4 * u, vw, 3.4 * u, "#3f4665");
    R(0, groundY - 3.4 * u, vw, 0.25 * u, "#586084");
    R(0, groundY - 0.5 * u, vw, 0.5 * u, "#2e334d");

    // 地板（透视砖）
    R(0, groundY, vw, vh - groundY, "#6a584a");
    for (let i = 0; i * u < vh - groundY + u; i++) {
      const y = groundY + i * u;
      R(0, y, vw, 0.12 * u, "#7a6656");
      const inset = i * u * 0.3;
      for (let x = -inset; x < vw; x += u * 2) R(x, y, u, 0.12 * u, "#4c3f37");
    }

    // 窗户（左）
    const winX = 1.5 * u;
    // 矮屏：窗户上移 0.7u、缩高 0.2u —— 让窗与窗帘底边高于台灯罩顶，
    // 避免 375/1280 台灯罩压住右窗帘（P2 回归项），同时给工位留出墙面
    const winY = (shortView ? 0.8 : 1.5) * u;
    const winW = 3.2 * u; // 原 3.6u：画面最大最亮物体，缩小降抢戏
    const winH = (shortView ? 1.9 : 2.1) * u;
    R(winX - 0.35 * u, winY - 0.35 * u, winW + 0.7 * u, winH + 0.7 * u, "#262b42");
    R(winX, winY, winW, winH, "#5fa9d6");
    R(winX, winY, winW, winH * 0.42, "#8ec4e8");
    R(winX + 0.4 * u, winY + 0.5 * u, 1.1 * u, 0.35 * u, "#eef8ff");
    R(winX + 0.75 * u, winY + 0.32 * u, 0.7 * u, 0.3 * u, "#eef8ff");
    R(winX + 2.2 * u, winY + 1.35 * u, 0.95 * u, 0.3 * u, "#dff2ff");
    R(winX + winW / 2 - 0.1 * u, winY, 0.2 * u, winH, "#262b42");
    R(winX, winY + winH / 2 - 0.1 * u, winW, 0.2 * u, "#262b42");
    R(winX - 0.75 * u, winY - 0.5 * u, 0.7 * u, winH + 0.9 * u, "#9d4e4b"); // 左帘
    R(winX + winW + 0.05 * u, winY - 0.5 * u, 0.7 * u, winH + 0.9 * u, "#9d4e4b"); // 右帘

    // 挂钟（右上）
    const clockX = vw - 1.82 * u;
    // 2.1u：与吊装投影仪机身（body bottom = 1.55u）留 0.1u 余量，避免相切（P3）
    const clockY = (this.w / this.scale < 120 ? 1.3 : 2.1) * u;
    ctx.fillStyle = "#e8e2d0";
    ctx.beginPath();
    ctx.arc(clockX * s, clockY * s, 0.45 * u * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#262b42";
    ctx.lineWidth = Math.max(2, s);
    ctx.beginPath();
    ctx.arc(clockX * s, clockY * s, 0.45 * u * s, 0, Math.PI * 2);
    ctx.stroke();
    // 秒针：60 秒一圈（原来钟是死的）
    const secAng = ((performance.now() / 1000) % 60) / 60 * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = "#c05a4a";
    ctx.beginPath();
    ctx.moveTo(clockX * s, clockY * s);
    ctx.lineTo((clockX + Math.cos(secAng) * 0.34 * u) * s, (clockY + Math.sin(secAng) * 0.34 * u) * s);
    ctx.stroke();
    ctx.strokeStyle = "#262b42";
    ctx.beginPath();
    ctx.moveTo(clockX * s, clockY * s);
    ctx.lineTo(clockX * s + 0.2 * u * s, clockY * s - 0.14 * u * s);
    ctx.stroke();

    // 地毯（桌下，锚定工位；需购买「毛绒地毯」）
    if (this.decor.includes("rug")) {
      ctx.globalAlpha = 0.82;
      R(vw / 2 - 2.3 * u, groundY + 0.55 * u, 4.6 * u, 1.6 * u, "#8a5f4a"); // 外沿
      R(vw / 2 - 1.95 * u, groundY + 0.7 * u, 3.9 * u, 1.3 * u, "#a97556"); // 毯面
      R(vw / 2 - 1.7 * u, groundY + 0.9 * u, 3.4 * u, 0.16 * u, "#c08a63"); // 花纹
      ctx.globalAlpha = 1;
    }

    // 公告板（右墙中部，避开饮水机）
    // 矮屏（桌面/平板横屏）：墙饰整体上移，把墙面下半区让给家具，避免墙饰与家具互压
    const boardX = shortView ? vw - 5.7 * u : vw - 3.9 * u;
    const boardY = shortView ? 2.2 * u : Math.min(4.6 * u, groundY - 4.4 * u);
    const bws = 1; // 短屏不画公告板（评审：短屏墙饰只留 1-2 件）
    if (!shortView) {
    R(boardX - 0.06 * u, boardY - 0.06 * u, 2.32 * u * bws, 1.52 * u * bws, "#262b42"); // 描边
    R(boardX, boardY, 2.2 * u * bws, 1.4 * u * bws, "#5f4529");
    R(boardX + 0.1 * u * bws, boardY + 0.1 * u * bws, 2.0 * u * bws, 1.2 * u * bws, "#b8a982");
    R(boardX + 0.25 * u * bws, boardY + 0.28 * u * bws, 0.75 * u * bws, 0.18 * u * bws, "#c05a4a");
    R(boardX + 0.25 * u * bws, boardY + 0.6 * u * bws, 1.3 * u * bws, 0.11 * u * bws, "#8a7a58");
    R(boardX + 0.25 * u * bws, boardY + 0.8 * u * bws, 1 * u * bws, 0.11 * u * bws, "#8a7a58");
    // 便签左移 0.05u：右缘不再超板框 2px（P3）
    R(boardX + 1.5 * u * bws, boardY + 0.3 * u * bws, 0.75 * u * bws, 0.55 * u * bws, "#f3e27a");
    R(boardX + 1.62 * u * bws, boardY + 0.85 * u * bws, 0.4 * u * bws, 0.36 * u * bws, "#9fe0a0");
    if (this.note) {
      // 便签文字按便签内宽截断（原来固定 8 字会溢出 25px、压到深色墙上读不清）
      const noteMaxW = 0.67 * u * bws * s - 2 * s;
      ctx.font = `bold ${Math.max(8, Math.round(1.1 * s))}px system-ui`;
      ctx.textAlign = "left";
      let txt = "";
      for (const ch of this.note) {
        if (ctx.measureText(txt + ch).width > noteMaxW) break;
        txt += ch;
      }
      // nx/ny：文字上沿落在便签内、右侧不越板框（P3，实测原来上沿高出 1.5px）
      const nx = Math.round((boardX + 1.58 * u * bws) * s);
      const ny = Math.round((boardY + 0.52 * u * bws) * s);
      ctx.lineWidth = Math.max(1, s * 0.4);
      ctx.strokeStyle = "rgba(58,48,32,0.55)";
      ctx.strokeText(txt, nx, ny);
      ctx.fillStyle = "#3a3020";
      ctx.fillText(txt, nx, ny);
    }
    }

    // 吊灯
    R(vw / 2 - 0.07 * u, 0, 0.14 * u, 1 * u, "#262b42");
    R(vw / 2 - 0.9 * u, 1 * u, 1.8 * u, 0.42 * u, "#4b5271");
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = "#ffe9a8";
    ctx.beginPath();
    ctx.moveTo((vw / 2 - 1.3 * u) * s, 1.42 * u * s);
    ctx.lineTo((vw / 2 + 1.3 * u) * s, 1.42 * u * s);
    ctx.lineTo((vw / 2 + 2.6 * u) * s, groundY * s);
    ctx.lineTo((vw / 2 - 2.6 * u) * s, groundY * s);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    // 工位家具（批次 3）：只有买了才画出来
    this.drawDecor(ctx, s, u, vw, groundY, R);

    // 绿植（左下）：矮圆盆 + 分叶（需购买「绿萝」）
    if (this.decor.includes("plant")) {
    const plantX = 1.4 * u;
    const potTop = groundY - 0.6 * u; // 盆口
    ctx.globalAlpha = 0.24;
    R(plantX - 0.05 * u, groundY - 0.08 * u, 0.85 * u, 0.2 * u, "#262b42"); // 盆阴影
    ctx.globalAlpha = 1;
    R(plantX - 0.05 * u, potTop - 0.05 * u, 0.85 * u, 0.7 * u, "#262b42"); // 描边
    R(plantX, potTop, 0.75 * u, 0.6 * u, "#a4643f"); // 盆身
    R(plantX - 0.06 * u, potTop - 0.1 * u, 0.87 * u, 0.13 * u, "#8a4f2f"); // 盆沿
    R(plantX + 0.1 * u, potTop + 0.05 * u, 0.55 * u, 0.08 * u, "#4a3021"); // 土
    ctx.fillStyle = "#4f8f53";
    // 叶簇：以盆口中心为锚点向上堆叠
    const cx = plantX + 0.38 * u;
    for (const [dx, dy, r] of [
      [0, 0.4, 0.21],
      [-0.21, 0.62, 0.19],
      [0.21, 0.62, 0.19],
      [-0.1, 0.84, 0.18],
      [0.13, 0.82, 0.18],
      [0.01, 1.03, 0.16],
    ] as const) {
      ctx.beginPath();
      ctx.arc((cx + dx * u) * s, (potTop - dy * u) * s, r * u * s, 0, Math.PI * 2);
      ctx.fill();
    }
    }

    const { worker, computer, cooler } = this.sprites;

    // ================= 工位 =================
    // 用户反馈：桌子太大、人物/电脑太小 → 桌子收窄、角色与显示器放大
    const deskW = SCENE_METRICS.deskWidthU * u;
    const deskX = vw / 2 - deskW / 2;
    const deskY = groundY - 2 * u;
    const WORKER_SIZE = SCENE_METRICS.workerSizeU * u;
    const PC_SIZE = SCENE_METRICS.pcSizeU * u;

    // 饮水机（右墙脚，桌子右侧）：2u 高、底边贴地（用户反馈：之前太小）
    const COOLER_SIZE = SCENE_METRICS.coolerSizeU * u;
    const coolerX = vw - 2.15 * u;
    const coolerY = groundY - snappedSpriteHeightU(SCENE_METRICS.coolerSizeU, s); // 精确贴地（原来会浮 4-7px）
    // 接触阴影
    ctx.globalAlpha = 0.28;
    R(coolerX + 0.15 * u, groundY - 0.12 * u, COOLER_SIZE * 0.75, 0.28 * u, "#262b42");
    ctx.globalAlpha = 1;
    if (cooler) {
      cooler.draw(ctx, this.coolerCol, SPRITE_MAP.cooler.row, coolerX, coolerY, s, COOLER_SIZE);
    } else {
      R(coolerX, coolerY, COOLER_SIZE, COOLER_SIZE, "#9ec8e8");
    }

    // 职员（坐姿，先画——桌沿会盖住下半身）
    const row = this.drinkUntil >= 0 ? SPRITE_MAP.worker.drinkingRow : SPRITE_MAP.worker.typingRow;
    // 人物底部落在桌沿下方一点（被桌板自然遮住），整体比原来大 75%
    // 人物略偏左，显示器偏右：形成"坐在桌前偏一侧"的自然构图，互不遮挡太多
    const wkrX = vw / 2 - WORKER_SIZE / 2 - 0.18 * u;
    // 坐姿锚定：按"整数吸附后的真实高度"算 y，保证底边精确落在桌板厚度之内（不会露出脚）
    const wkrY = deskY + SCENE_METRICS.workerSeatOverlapU * u - snappedSpriteHeightU(SCENE_METRICS.workerSizeU, s);
    const activeWorker = this.sprites.workers?.[this.palette % (this.sprites.workers.length || 1)] ?? worker;
    if (activeWorker) {
      activeWorker.draw(ctx, this.workerCol, row, wkrX, wkrY, s, WORKER_SIZE);
    } else {
      R(wkrX, wkrY, WORKER_SIZE, WORKER_SIZE, "#e8c8a8");
    }

    // 桌面 + 桌腿 + 横撑
    ctx.globalAlpha = 0.22;
    R(deskX + 0.1 * u, groundY + 0.05 * u, deskW - 0.2 * u, 0.35 * u, "#262b42"); // 桌子落地阴影
    ctx.globalAlpha = 1;
    R(deskX - 0.06 * u, deskY - 0.06 * u, deskW + 0.12 * u, (SCENE_METRICS.deskTopThicknessU + 0.12) * u, "#262b42"); // 桌板描边
    R(deskX, deskY, deskW, SCENE_METRICS.deskTopThicknessU * u, "#8a6a4a"); // 桌面（原 0.5u 太厚）
    R(deskX, deskY, deskW, 0.08 * u, "#a5825c"); // 高光
    R(deskX, deskY + SCENE_METRICS.deskTopThicknessU * u, deskW, 0.06 * u, "#4a3021"); // 桌沿描边
    R(deskX + 0.2 * u, deskY + SCENE_METRICS.deskTopThicknessU * u + 0.06 * u, 0.24 * u, 2.12 * u, "#6d5238");
    R(deskX + deskW - 0.44 * u, deskY + SCENE_METRICS.deskTopThicknessU * u + 0.06 * u, 0.24 * u, 2.12 * u, "#6d5238");
    R(deskX + 0.2 * u, deskY + 2.1 * u, deskW - 0.4 * u, 0.16 * u, "#5d4630");

    // 显示器（桌上正对职员，放大到 1.25u 并坐在桌板上）
    const pcX = vw / 2 - PC_SIZE / 2 + SCENE_METRICS.pcOffsetU * u;
    const pcY = deskY - PC_SIZE + 0.1 * u;
    if (computer) {
      computer.draw(ctx, this.screenCol, SPRITE_MAP.computer.screenRow, pcX, pcY, s, PC_SIZE);
    } else {
      R(pcX, pcY, PC_SIZE, PC_SIZE, "#c8c8d8");
    }

    // 键盘由人物/显示器精灵自带，不再手绘（避免双键盘重叠）

    // 桌面小物：马克杯 + 文件堆（都放在桌面左侧，避开显示器精灵自带的键盘）
    R(deskX + 0.02 * u, deskY - 0.44 * u, 0.34 * u, 0.44 * u, "#ddd6c6"); // 杯子
    R(deskX + 0.10 * u, deskY - 0.33 * u, 0.16 * u, 0.18 * u, "#4a3021"); // 咖啡
    R(deskX + 0.42 * u, deskY - 0.26 * u, 0.40 * u, 0.26 * u, "#cfd6e6"); // 文件堆
    R(deskX + 0.47 * u, deskY - 0.38 * u, 0.30 * u, 0.16 * u, "#e8eefc"); // 最上面一张

    // 护眼台灯（桌面上方，挂在桌板右侧）
    if (this.decor.includes("lamp")) {
      const lx = vw / 2 - 1.45 * u; // 固定在桌面左侧（窗抬高后不再压窗帘；放右侧会被显示器挡住）
      const ly = groundY - 3.05 * u; // 杆底 ≈ 桌面（groundY-2u），略低避开窗帘
      R(lx, ly, 0.18 * u, 1.2 * u, "#8a8f9c"); // 灯杆
      R(lx - 0.25 * u, ly - 0.3 * u, 0.72 * u, 0.32 * u, "#ffd76e"); // 灯罩
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = "#ffe9a8";
      ctx.beginPath();
      ctx.moveTo((lx - 0.2 * u) * s, (ly - 0.02 * u) * s);
      ctx.lineTo((lx + 0.5 * u) * s, (ly - 0.02 * u) * s);
      ctx.lineTo((lx + 0.85 * u) * s, (ly + 1.5 * u) * s);
      ctx.lineTo((lx - 0.55 * u) * s, (ly + 1.5 * u) * s);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }


    // ===== 前景层（在桌子之后绘制，形成"靠近镜头"的层次）=====
    // 桌面小物接触阴影（让马克杯/文件不"贴"在桌面上）
    ctx.globalAlpha = 0.2;
    R(deskX + 0.04 * u, deskY + 0.22 * u, 0.32 * u, 0.06 * u, "#4a3021");
    R(deskX + 0.44 * u, deskY + 0.2 * u, 0.38 * u, 0.06 * u, "#4a3021");
    ctx.globalAlpha = 1;


    // ================= 提示 / 事件横幅 =================
    ctx.textAlign = "center";
    if (this.events && this.events.bossUntil > this.gameTime && this.events.bossVariant !== "choice") {
      // 老板巡逻横幅：choice 变体有自己的弹层（按钮+倒计时），不再重复画横幅
      const remain = Math.ceil(this.events.bossUntil - this.gameTime);
      const { bossVariant, bossTaps } = this.events;
      const bw = vw * 0.72;
      const bx = (vw - bw) / 2;
      const by = 0.5 * u;
      R(bx, by, bw, 1.5 * u, "#b3413c"); // 统一用危险红（原按变体绿/红混用，语义冲突）
      R(bx, by, bw, 0.12 * u, "#d4564f");
      ctx.fillStyle = "#fff";
      ctx.font = `bold ${Math.max(16, 3.4 * s)}px system-ui`;
      ctx.fillText(bossBannerText(bossVariant, remain, bossTaps), (vw / 2) * s, (by + 0.98 * u) * s);
    } else if (this.events && this.events.memeUntil > this.gameTime) {
      // 同事丢梗：气泡目标
      const mx = this.memePos.x * s;
      const my = this.memePos.y * s;
      const bob = Math.sin(this.gameTime * 6) * 2 * s;
      ctx.fillStyle = "#ffd76e";
      ctx.beginPath();
      ctx.arc(mx, my + bob, 0.95 * u * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#8a6b1f";
      ctx.lineWidth = Math.max(2, s);
      ctx.stroke();
      ctx.fillStyle = "#4a3200";
      ctx.font = `bold ${Math.max(14, 2.6 * s)}px system-ui`;
      ctx.fillText("丢梗!", mx, my + bob + 1 * s);
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.font = `bold ${Math.max(14, 2.8 * s)}px system-ui`;
      ctx.fillText(`戳它 +${MEME_REWARD_CLICKS}×点击力`, (vw / 2) * s, 2.3 * u * s);
    } else {
      if (!this.hideHint && this.showTapHint !== false) {
        // 点击引导：桌面上方上下浮动的「+1」提示，明确"点这里"
        const bob = Math.sin(performance.now() / 380) * 0.18 * u;
        const hx = (vw / 2) * s;
        const hy = (deskY - 0.75 * u + bob) * s;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = "#ffd76e";
        ctx.strokeStyle = "#262b42";
        ctx.lineWidth = Math.max(2, s * 0.7);
        const fs2 = Math.round(Math.max(14, 2.6 * s));
        ctx.font = `bold ${fs2}px system-ui`;
        ctx.textAlign = "center";
        ctx.strokeText("▾", hx, Math.round(hy));
        ctx.fillText("▾", hx, Math.round(hy));
        ctx.globalAlpha = 1;
      }
      if (!this.hideHint) {
        const fs = Math.round(Math.max(16, 3 * s));
        ctx.font = `bold ${fs}px system-ui`;
        ctx.lineWidth = Math.max(2, s * 0.8);
        ctx.strokeStyle = "rgba(20,22,36,0.8)";
        ctx.strokeText("戳屏幕摸鱼", Math.round((vw / 2) * s), Math.round((groundY + 2.8 * u) * s));
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.fillText("戳屏幕摸鱼", Math.round((vw / 2) * s), Math.round((groundY + 2.8 * u) * s));
      }
    }

    this.fx.draw(ctx, s, this.w, this.h);
  }

  /**
   * 工位家具绘制（批次 3）：除绿植/地毯在各自位置外，其余都在这里画。
   * 全部用矩形/圆角的像素块，风格与场景一致。
   */
  private drawDecor(
    ctx: CanvasRenderingContext2D,
    s: number,
    u: number,
    vw: number,
    groundY: number,
    R: (x: number, y: number, w: number, h: number, color: string) => void,
  ): void {
    const has = (id: string): boolean => this.decor.includes(id);
    const shortView = groundY < 7 * 16;
    const deskY = (): number => groundY - 2 * u;


    // 迷你冰箱（右墙脚，饮水机左侧）
    if (has("fridge")) {
      const fx = 0.22 * u;
      const fy = groundY - 2.05 * u;
      ctx.globalAlpha = 0.26;
      R(fx + 0.04 * u, groundY - 0.1 * u, 1.02 * u, 0.26 * u, "#262b42"); // 接触阴影
      ctx.globalAlpha = 1;
      R(fx - 0.05 * u, fy - 0.05 * u, 1.05 * u, 2.15 * u, "#262b42"); // 描边
      R(fx, fy, 0.95 * u, 2.05 * u, "#d8e3ea");
      R(fx, fy + 0.85 * u, 0.95 * u, 0.09 * u, "#9fb0bb");
      R(fx + 0.78 * u, fy + 0.3 * u, 0.1 * u, 0.35 * u, "#8a9aa5"); // 上把手
      R(fx + 0.78 * u, fy + 1.05 * u, 0.1 * u, 0.45 * u, "#8a9aa5"); // 下把手
    }

    // 按摩椅：做成"人物身后的椅背+头枕+扶手"，不占地面空间（避免与饮水机/桌腿抢位）
    if (has("chair")) {
      const cbX = vw / 2 - 1.0 * u;
      const cbTop = deskY() - 1.75 * u; // 略高于头顶（人物头顶在 deskY-1.38u 附近）
      const cbBottom = deskY(); // 底边藏在桌面下
      // 椅背主体
      R(cbX, cbTop, 2.0 * u, cbBottom - cbTop, "#4a3b52");
      // 侧翼（比人物宽，露出左右两条）
      R(cbX, cbTop + 0.25 * u, 0.22 * u, 1.5 * u, "#5d4a66");
      R(cbX + 1.78 * u, cbTop + 0.25 * u, 0.22 * u, 1.5 * u, "#6b5680");
      // 头枕
      R(cbX + 0.25 * u, cbTop - 0.22 * u, 1.5 * u, 0.3 * u, "#6b5680");
      R(cbX + 0.3 * u, cbTop - 0.16 * u, 1.4 * u, 0.12 * u, "#7d6a94");
    }

    // 鱼缸（左墙，绿植上方）
    if (has("aquarium") && !shortView) {
      // 高度自适应：矮屏时挂在右侧墙面下方（公告板已上移），避免与公告板/挂钟重叠
      const tws = shortView ? 0.75 : 1; // 短屏等比缩小
      // 正常高度：挂在公告板右侧（避开挂钟）；矮墙：挪到左墙绿植上方，避免墙饰互压
      const ax = vw - 1.75 * u;
      const ay = 2.9 * u;
      R(ax - 0.08 * u * tws, ay - 0.14 * u * tws, 1.66 * u * tws, 1.34 * u * tws, "#262b42"); // 描边
      R(ax, ay, 1.6 * u * tws, 1.2 * u * tws, "#3f6f8a"); // 水
      R(ax - 0.06 * u * tws, ay - 0.1 * u * tws, 1.72 * u * tws, 0.12 * u * tws, "#8a9aa5");
      R(ax - 0.06 * u * tws, ay + 1.16 * u * tws, 1.72 * u * tws, 0.16 * u * tws, "#6b7880");
      // 两条小鱼（带轻微游动）
      const swim = Math.sin(performance.now() / 1400) * 0.12 * u;
      R(ax + 0.3 * u * tws + swim, ay + 0.35 * u * tws, 0.28 * u * tws, 0.16 * u * tws, "#ffd76e");
      R(ax + 0.95 * u * tws - swim, ay + 0.7 * u * tws, 0.28 * u * tws, 0.16 * u * tws, "#ff9e9e");
    }

    // 投影仪（吊在天花板）：短屏不画，避免与挂钟/鱼缸/窗打架
    if (has("projector") && !shortView) {
      const pws = shortView ? 0.8 : 1;
      const px = shortView ? vw - 2.6 * u : vw / 2 + 2.6 * u; // 原居中偏右会压窗户，挪到窗右侧
      const py = 0.25 * u;
      R(px - 0.04 * u, py, 0.38 * u, 0.9 * u, "#262b42"); // 吊杆描边
      R(px, py, 0.3 * u, 0.9 * u, "#55596b"); // 吊杆
      R(px - 0.55 * u * pws, py + 0.8 * u, 1.2 * u * pws, 0.5 * u * pws, "#6f7488"); // 机身
      R(px + 0.6 * u * pws, py + 0.92 * u, 0.26 * u * pws, 0.26 * u * pws, "#9fe0ff"); // 镜头
      // 投到地面的光斑
      // 光斑：轻微漂移（原来完全静止）
      const drift = Math.sin(performance.now() / 2400) * 0.35 * u;
      ctx.globalAlpha = 0.07 + Math.sin(performance.now() / 1700) * 0.02;
      ctx.fillStyle = "#cfe8ff";
      ctx.beginPath();
      ctx.moveTo((px + 0.9 * u + drift) * s, (1.5 * u) * s);
      ctx.lineTo((px + 2.3 * u + drift) * s, (1.5 * u) * s);
      ctx.lineTo((px + 3.9 * u + drift) * s, groundY * s);
      ctx.lineTo((px - 0.7 * u + drift) * s, groundY * s);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 工位猫窝（桌下地面）：窝 + 一只猫
    if (has("catbed")) {
      // bx 左移 0.09u：不再被右侧桌腿压 1.5px；by 抬 0.015u：窝底离地 2px → 0.7px
      const bx = vw / 2 - 0.24 * u;
      const by = groundY - 0.765 * u;
      ctx.globalAlpha = 0.24;
      R(bx - 0.05 * u, groundY + 0.16 * u, 1.52 * u, 0.22 * u, "#262b42"); // 接触阴影
      ctx.globalAlpha = 1;
      R(bx - 0.05 * u, by - 0.05 * u, 1.5 * u, 0.8 * u, "#262b42"); // 描边
      R(bx, by + 0.35 * u, 1.4 * u, 0.4 * u, "#a4643f"); // 窝底
      R(bx + 0.05 * u, by, 1.3 * u, 0.45 * u, "#c47a4f"); // 窝沿
      // 猫（趴着，尾巴动）
      const reduceMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
      const wobble = reduceMotion ? 0 : Math.sin(performance.now() / 420) * 0.06;
      R(bx + 0.3 * u, by + 0.06 * u, 0.75 * u, 0.32 * u, "#f0d8b8"); // 身体
      R(bx + 0.85 * u, by - 0.02 * u, 0.34 * u, 0.3 * u, "#f0d8b8"); // 头
      // 耳朵：让“猫”不再是面包/枕头（P3 辨识度）
      R(bx + 0.88 * u, by - 0.11 * u, 0.1 * u, 0.1 * u, "#f0d8b8");
      R(bx + 1.04 * u, by - 0.11 * u, 0.1 * u, 0.1 * u, "#f0d8b8");
      R(bx + 0.92 * u, by + 0.06 * u, 0.07 * u, 0.09 * u, "#3a3020"); // 眼
      // 胡须（1u 内极细两条）
      R(bx + 0.74 * u, by + 0.1 * u, 0.11 * u, 0.03 * u, "#e2c9a8");
      R(bx + 1.19 * u, by + 0.1 * u, 0.11 * u, 0.03 * u, "#e2c9a8");
      R(bx + 0.06 * u, by + 0.18 * u + wobble * u, 0.34 * u, 0.1 * u, "#f0d8b8"); // 尾巴
      R(bx + 0.02 * u, by + 0.10 * u + wobble * u, 0.12 * u, 0.1 * u, "#f0d8b8"); // 尾巴上翘一段
    }
  }

  /** CSS 坐标 → 画布内坐标（供 fx 定位） */
  toVirtual(clientX: number, clientY: number, canvas: HTMLCanvasElement): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }
}

/** 巡逻变体横幅文案 */
export function bossBannerText(variant: BossVariant, remain: number, taps: number): string {
  if (variant === "choice") return `回合制老板来了！看线索选应对（${remain}s）`;
  return bossLine(variant, remain, Math.min(taps, variant === "blitz" ? BOSS_BLITZ_TARGET : BOSS_TYPE_TARGET));
}
