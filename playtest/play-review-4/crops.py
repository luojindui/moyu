#!/usr/bin/env python3
# 第四轮 NEAREST 放大裁切（净 4–8×）。坐标全部来自 metrics.json（真实渲染帧量测）。
import json, os
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(DIR, "metrics.json")))
G = M["geom"]
OUT = []
MAXW = 1600


def as_rect(r):
    if r is None: return None
    if "x" in r and "w" in r: return r
    if "cx" in r: return {"x": r["cx"] - r["r"], "y": r["cy"] - r["r"], "w": 2 * r["r"], "h": 2 * r["r"]}
    return None


def union(rects, pad=10):
    rs = [x for x in (as_rect(r) for r in rects) if x]
    if not rs: return None
    x0 = min(r["x"] for r in rs) - pad; y0 = min(r["y"] for r in rs) - pad
    x1 = max(r["x"] + r["w"] for r in rs) + pad; y1 = max(r["y"] + r["h"] for r in rs) + pad
    x0 = max(0, x0); y0 = max(0, y0)
    return {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}


def crop(imgfile, rect, net, out, label, dsf=2):
    if not rect:
        print("  [skip]", out); return
    im = Image.open(os.path.join(DIR, imgfile)).convert("RGB")
    x = int(round(rect["x"] * dsf)); y = int(round(rect["y"] * dsf))
    w = max(2, int(round(rect["w"] * dsf))); h = max(2, int(round(rect["h"] * dsf)))
    x = max(0, min(x, im.width - 2)); y = max(0, min(y, im.height - 2))
    w = min(w, im.width - x); h = min(h, im.height - y)
    c = im.crop((x, y, x + w, y + h))
    f = max(1, int(round(net / dsf)))
    while c.width * f > MAXW and f > 1: f -= 1
    o = c.resize((c.width * f, c.height * f), Image.NEAREST)
    o.save(os.path.join(DIR, out))
    OUT.append({"file": out, "label": label, "src": imgfile, "rect": rect, "netZoom": dsf * f, "size": [o.width, o.height]})
    print(f"  {out} {o.width}x{o.height} net {dsf*f}x  {label}")


g = G["390"]; f1 = M["fix1_lamp"]["390"]; f3 = M["fix3_clock"]["390"]
print("=== 390（A11 全部家具 + A00 任务条 + A13 老板 + A03/A04 首购对比）===")
crop("A11-main-decorated-390.png", union([g["worker"], g["desk"]], 8), 8, "z390-person-desk.png", "人物与桌沿：脚是否露出")
crop("A11-main-decorated-390.png", union([g["worker"], g["pc"]], 8), 8, "z390-monitor-face.png", "显示器与脸")
crop("A11-main-decorated-390.png", union([g["lamp_shade"], g["lamp_pole"], g["mug"], g["files"]], 8), 8, "z390-lamp.png", "台灯：灯罩/灯杆/马克杯遮挡（本机 8×）")
crop("A11-main-decorated-390.png", union([f3["clockBBoxWithStroke"], f3["rightCurtain"]], 8), 6, "z390-clock-curtain.png", "挂钟 × 右窗帘")
crop("A11-main-decorated-390.png", union([g["clock"] and as_rect(g["clock"]), g["aqua"], g["board_outer"], g["proj_body"]], 8), 4, "z390-wall-right.png", "挂钟/鱼缸/公告板/投影仪 互穿")
crop("A11-main-decorated-390.png", union([g["sticky"], g["board_outer"]], 4), 8, "z390-board-note.png", "公告板便签文字（8×）")
crop("A11-main-decorated-390.png", union([g["catbed_outline"], g["catbed_shadow"], g["catbed_rim"]] + (g["desk_legs"] or []), 10), 8, "z390-catbed.png", "猫窝贴地 + 自带阴影条 + 桌腿")
crop("A11-main-decorated-390.png", union([g["fridge"], g["plant_pot"]] + (g["plant_leaf"] or []), 8), 5, "z390-fridge-plant.png", "冰箱/绿植 贴地")
crop("A11-main-decorated-390.png", union([g["cooler"]], 10), 8, "z390-cooler.png", "饮水机贴地 + 像素整数倍")
crop("A11-main-decorated-390.png", union([g["rug_outer"], g["fabsGrid"] if "fabsGrid" in g else None], 4) or union([g["rug_outer"]], 4), 4, "z390-fabs-rug.png", "FAB 网格 × 地毯右上角")
# FAB 网格用 evidence 里的 ui 值
fabgrid = M["layout"]["390"]["fabsGrid"]
crop("A11-main-decorated-390.png", union([fabgrid, g["rug_outer"]], 10), 4, "z390-fabs-rug.png", "FAB 2×2 × 地毯右上角")
crop("A11-main-decorated-390.png", union([fabgrid], 4), 8, "z390-fab-badges.png", "FAB 角标（精力/天赋）是否出圆")
crop("A11-main-decorated-390.png", union([g["worker"]], 6), 8, "z390-worker-pixels.png", "人物精灵 NEAREST 整数倍")
crop("A00-main-boot-390.png", {"x": 0, "y": 62, "w": 390, "h": 120}, 4, "z390-quest-overlay.png", "新手任务条浮层：盖住画布顶部/吊灯线")
crop("A03-first-buy-before-390.png", {"x": 0, "y": 460, "w": 390, "h": 130}, 4, "z390-firstbuy-before-ground.png", "首购前：地面线/画布下缘（同一裁切框）")
crop("A04-first-buy-after-390.png", {"x": 0, "y": 460, "w": 390, "h": 130}, 4, "z390-firstbuy-after-ground.png", "首购后：同框 → 地面线上移 9px")
crop("A13-boss-result-390.png", {"x": 20, "y": 405, "w": 350, "h": 190}, 4, "z390-boss-picked.png", "老板结算：选中行仅 brightness(1.15)+scale(.98)")
crop("D02-boss-result-390.png", {"x": 20, "y": 430, "w": 350, "h": 190}, 4, "z-boss-result-green.png", "老板答对：绿色 +90 台词")

g = G["375"]; f1 = M["fix1_lamp"]["375"]; f3 = M["fix3_clock"]["375"]
print("=== 375（B01 + B00 任务条）===")
crop("B01-main-375.png", union([g["lamp_shade"], g["lamp_pole"], g["window"], g["curtains"][-1], g["mug"]], 10), 4, "z375-lamp-window.png", "375 台灯（灯罩/灯杆/马克杯）× 窗/右帘")
crop("B01-main-375.png", union([f3["clockBBoxWithStroke"], f3["rightCurtain"]], 6), 8, "z375-clock-curtain.png", "375 挂钟描边 × 右窗帘（8×）")
crop("B01-main-375.png", union([g["worker"], g["desk"]], 8), 8, "z375-person-desk.png", "375 人物与桌沿")
crop("B01-main-375.png", union([g["worker"], g["pc"]], 8), 8, "z375-monitor-face.png", "375 显示器与脸")
crop("B01-main-375.png", {"x": 120, "y": 80, "w": 200, "h": 80}, 6, "z375-chandelier-window.png", "375 吊灯罩压窗玻璃（P3）")
crop("B01-main-375.png", union([g["catbed_outline"], g["catbed_shadow"], g["catbed_rim"]] + (g["desk_legs"] or []), 10), 8, "z375-catbed.png", "375 猫窝贴地/阴影条")
crop("B01-main-375.png", union([g["cooler"], g["fridge"], g["plant_pot"]], 8), 4, "z375-ground.png", "375 饮水机/冰箱/绿植 贴地")
crop("B01-main-375.png", union([M["layout"]["375"]["fabsGrid"], g["rug_outer"]], 8), 4, "z375-fabs-rug-cooler.png", "375 FAB 2×2 × 地毯/饮水机")
crop("B00-quest-overlay-375.png", {"x": 0, "y": 40, "w": 375, "h": 120}, 4, "z375-quest-overlay.png", "375 任务条浮层（吞点击带 46px）")

g = G["1280"]; f1 = M["fix1_lamp"]["1280"]; f3 = M["fix3_clock"]["1280"]
print("=== 1280（C01 + C00 任务条 + C02 首购后）===")
crop("C01-main-1280.png", union([g["lamp_shade"], g["lamp_pole"], g["mug"], g["files"], g["window"], g["curtains"][-1]], 12), 4, "z1280-lamp-window.png", "1280 台灯/灯杆/马克杯 × 窗/右帘")
crop("C01-main-1280.png", union([f3["clockBBoxWithStroke"], g["curtains"][-1], g["window"]], 10), 4, "z1280-clock-window.png", "1280 挂钟/窗/右帘")
crop("C01-main-1280.png", union([g["worker"], g["desk"]], 10), 6, "z1280-person-desk.png", "1280 人物与桌沿")
crop("C01-main-1280.png", union([g["aqua"], g["board_outer"], g["proj_body"], g["clock"] and as_rect(g["clock"])], 10), 4, "z1280-wall-right.png", "1280 鱼缸/公告板/投影仪/挂钟 互穿")
crop("C01-main-1280.png", union([g["catbed_outline"], g["catbed_shadow"], g["catbed_rim"]], 10), 6, "z1280-catbed.png", "1280 猫窝贴地/阴影条")
crop("C01-main-1280.png", {"x": 1090, "y": 300, "w": 190, "h": 200}, 4, "z1280-right-blank.png", "1280 右侧空白（app 右缘）")
crop("C01-main-1280.png", union([M["layout"]["1280"]["fabsGrid"], g["rug_outer"]], 10), 4, "z1280-fabs-rug.png", "1280 FAB × 地毯")
crop("C00-quest-overlay-1280.png", {"x": 190, "y": 60, "w": 380, "h": 110}, 4, "z1280-quest-overlay.png", "1280 任务条浮层")
crop("C02-first-buy-after-1280.png", {"x": 190, "y": 60, "w": 900, "h": 120}, 2, "z1280-firstbuy-after.png", "1280 首购后 HUD/画布顶部")

json.dump(OUT, open(os.path.join(DIR, "crops.json"), "w"), ensure_ascii=False, indent=1)
print(f"\n共 {len(OUT)} 张裁切")