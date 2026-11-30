import type { GameState } from "./state";
import { UPGRADES, costOf, effectOf } from "./upgrades";
import { PRESTIGE_TUNING, canPrestige, prestigeGain, prestigeMultiplier } from "./prestige";

/**
 * 节奏沟通（用户反馈：后期「升级要几百万、点一次才一点点」）
 * 这里只做「把真实 pacing 翻译成玩家能懂的文案」所需的纯计算，不改变任何数值。
 */

/** 估算用的点击速度（文案里假设玩家会点几下，但不是主要来源） */
export const ASSUMED_CPS = 5;
/** 点击次数超过这个值就不再写「再戳 N 下」（否则会出现「再戳 289 万下」） */
export const CLICK_TEXT_MAX = 200;
/** 攒一次最便宜升级超过这个秒数 → 建议转生 */
export const PRESTIGE_HINT_SECONDS = 600;

/** 秒数 → 人话（12 秒 / 5 分钟 / 1.2 小时 / 3.5 天） */
export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0 秒";
  if (sec < 60) return `${Math.ceil(sec)} 秒`;
  if (sec < 3600) return `${Math.round(sec / 60)} 分钟`;
  if (sec < 86400) {
    const h = sec / 3600;
    return h < 10 ? `${h.toFixed(1)} 小时` : `${Math.round(h)} 小时`;
  }
  const d = sec / 86400;
  return d < 10 ? `${d.toFixed(1)} 天` : `${Math.round(d)} 天`;
}

/** 攒够 gap 需要多少秒（挂机 + 假设也在点） */
export function secondsToAfford(
  gap: number,
  idleRate: number,
  clickPower = 0,
  cps = ASSUMED_CPS,
): number {
  const rate = Math.max(0, idleRate) + Math.max(0, clickPower) * cps;
  if (gap <= 0) return 0;
  if (rate <= 0) return Infinity;
  return gap / rate;
}

/** 最便宜的下一次升级（用于「攒一次升级要多久」的判断） */
export function cheapestUpgrade(state: GameState): { id: string; name: string; price: number } {
  let best = { id: "", name: "", price: Infinity };
  for (const u of UPGRADES) {
    const price = costOf(u.id, state.levels[u.id] ?? 0);
    if (price < best.price) best = { id: u.id, name: u.name, price };
  }
  return best;
}

/** 攒一次最便宜升级要多少秒（只算挂机收入：转生决策看的是被动节奏） */
export function secondsToNextUpgrade(state: GameState): number {
  const { price } = cheapestUpgrade(state);
  const idle = effectOf(state).idleRate;
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (idle <= 0) return Infinity;
  return Math.max(0, price - state.moyu) / idle;
}

/**
 * 商店卡片「还差 / 再戳」文案。
 * 点击类升级：点击次数合理（≤200）时才写「再戳 N 下」；否则改写成时间估算，
 * 避免出现「再戳 2,896,338 下」这种让人以为点了没用的文案。
 */
export function affordanceText(o: {
  isClick: boolean;
  gap: number;
  clickPower: number;
  idleRate: number;
}): string {
  if (o.gap <= 0) return "";
  const cp = Math.max(1, o.clickPower);
  const clicks = Math.ceil(o.gap / cp);
  if (o.isClick && clicks <= CLICK_TEXT_MAX) return `再戳 ${clicks} 下`;
  const secs = secondsToAfford(o.gap, o.idleRate, o.clickPower);
  if (!Number.isFinite(secs)) return `还差 ${formatMoyuShort(o.gap)}`;
  return `约 ${formatDuration(secs)} 可买`;
}

function formatMoyuShort(n: number): string {
  if (n < 10_000) return String(Math.ceil(n));
  if (n < 100_000_000) return `${(n / 10_000).toFixed(1)}万`;
  return `${(n / 100_000_000).toFixed(1)}亿`;
}

export interface PrestigeAdvice {
  /** 是否建议现在转生 */
  suggest: boolean;
  /** 转生可得点数（不可转生为 0） */
  points: number;
  /** 当前总倍率 */
  multBefore: number;
  /** 转生后总倍率 */
  multAfter: number;
  /** 攒一次最便宜升级需要多少秒（当前） */
  secondsToNext: number;
  /** 估算转生后攒一次升级需要多少秒 */
  secondsToNextAfter: number;
  /** 最便宜升级的名字与价格（用于文案） */
  nextName: string;
  nextPrice: number;
}

/**
 * 转生建议：当「攒一次最便宜升级」超过 10 分钟（且已可转生）时提示玩家转生，
 * 并给出转生后预计的攒钱速度，避免玩家在硬墙前无意义挂机。
 */
export function prestigeAdvice(state: GameState): PrestigeAdvice {
  const points = canPrestige(state) ? prestigeGain(state) : 0;
  const multBefore = prestigeMultiplier(state.prestige);
  const multAfter = prestigeMultiplier(state.prestige + points);
  const { name, price } = cheapestUpgrade(state);
  const secondsToNext = secondsToNextUpgrade(state);
  const secondsToNextAfter = points > 0 ? estimateAfterPrestigeSeconds(state, points) : secondsToNext;
  const suggest = points > 0 && secondsToNext > PRESTIGE_HINT_SECONDS;
  return { suggest, points, multBefore, multAfter, secondsToNext, secondsToNextAfter, nextName: name, nextPrice: price };
}

/** 估算转生后「攒一次最便宜升级」需要多少秒：等级 ×0.8 + 倍率提升 */
function estimateAfterPrestigeSeconds(state: GameState, points: number): number {
  const kept: Record<string, number> = {};
  for (const [k, v] of Object.entries(state.levels)) {
    kept[k] = Math.floor((v as number) * PRESTIGE_TUNING.keepLevelRatio);
  }
  const hypothetical: GameState = { ...state, levels: kept, prestige: state.prestige + points, moyu: 0 };
  const { price } = cheapestUpgrade(hypothetical);
  const idle = effectOf(hypothetical).idleRate;
  if (idle <= 0) return Infinity;
  return price / idle;
}
