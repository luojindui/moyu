#!/usr/bin/env python3
# 第三轮验收 NEAREST 放大裁切（净 4–8×）。所有坐标来自 metrics.json（真实渲染帧量测）。
import json, os
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(DIR, "metrics.json")))
G = M["geom"]
OUT = []
MAXW = 1600


def image(tag):
    return {
        "390": "A11-main-after-boss-390.png",
        "390clean": "D01-main-clean-390.png",
        "375": "B01-main-375.png",
        "1280": "C01-main-1280.png",
    }[tag]


def as_rect(r):
    if r is None: return None
    if "x" in r: return r
    if "cx" in r:  # arc
        return {"x": r["cx"] - r["r"], "y": r["cy"] - r["r"], "w": 2 * r["r"], "h": 2 * r["r"]}
    return None


def union(rects, pad=12):
    rs = [x for x in (as_rect(r) for r in rects) if x]
    if not rs: return None
    x0 = min(r["x"] for r in rs) - pad
    y0 = min(r["y"] for r in rs) - pad
    x1 = max(r["x"] + r["w"] for r in rs) + pad
    y1 = max(r["y"] + r["h"] for r in rs) + pad
    return {"x": max(0, x0), "y": max(0, y0), "w": x1 - max(0, x0), "h": y1 - max(0, y0)}


def crop(tag, rect, net, out, label="", dsf=2):
    im = Image.open(os.path.join(DIR, image(tag))).convert("RGB")
    if not rect:
        print("  [skip]", out)
        return
    x = int(round(rect["x"] * dsf)); y = int(round(rect["y"] * dsf))
    w = max(2, int(round(rect["w"] * dsf))); h = max(2, int(round(rect["h"] * dsf)))
    x = max(0, min(x, im.width - 2)); y = max(0, min(y, im.height - 2))
    w = min(w, im.width - x); h = min(h, im.height - y)
    c = im.crop((x, y, x + w, y + h))
    f = max(1, int(round(net / dsf)))
    while c.width * f > MAXW and f > 1:
        f -= 1
    o = c.resize((c.width * f, c.height * f), Image.NEAREST)
    o.save(os.path.join(DIR, out))
    OUT.append({"file": out, "label": label, "rect": rect, "netZoom": dsf * f, "size": [o.width, o.height]})
    print(f"  {out} {o.width}x{o.height} net {dsf*f}x  {label}")


def crop_abs(file, rect, net, out, label="", dsf=2):
    im = Image.open(os.path.join(DIR, file)).convert("RGB")
    x = int(round(rect["x"] * dsf)); y = int(round(rect["y"] * dsf))
    w = max(2, int(round(rect["w"] * dsf))); h = max(2, int(round(rect["h"] * dsf)))
    x = max(0, min(x, im.width - 2)); y = max(0, min(y, im.height - 2))
    w = min(w, im.width - x); h = min(h, im.height - y)
    c = im.crop((x, y, x + w, y + h))
    f = max(1, int(round(net / dsf)))
    while c.width * f > MAXW and f > 1: f -= 1
    o = c.resize((c.width * f, c.height * f), Image.NEAREST)
    o.save(os.path.join(DIR, out))
    OUT.append({"file": out, "label": label, "rect": rect, "netZoom": dsf * f, "size": [o.width, o.height]})
    print(f"  {out} {o.width}x{o.height} net {dsf*f}x  {label}")


print("=== 390（A11 截图 + v390 真实帧几何）===")
g = G["390"]
crop("390", union([g["worker"], g["desk"]], 8), 8, "z390-person-desk.png", "人物与桌沿：脚是否露出")
crop("390", union([g["worker"], g["pc"]], 8), 8, "z390-monitor-face.png", "显示器与脸")
crop("390", union([g["board_outer"], g["sticky"]], 8), 8, "z390-board-note.png", "公告板便签文字（8×）")
crop("390", union([g["proj_body"], g["proj_lens"]], 8), 6, "z390-projector.png", "投影仪机身")
# 投影仪+挂钟（用 metrics 中的钟 bbox）
clk = M["fixes"]["5_projector_clock"]["390"]
crop("390", union([clk["projectorBody"], clk["clockBBoxWithStroke"]], 10), 6, "z390-projector-clock.png", "投影仪 × 挂钟 间隙")
crop("390", union([g["catbed_outline"], g["catbed_rim"], g["catbed_base"]] + g["desk_legs"], 12), 8, "z390-catbed.png", "猫窝贴地 + 桌腿 + 猫耳朵/胡须")
crop("390", union([g["mug"], g["files"], g["pc"]], 8), 7, "z390-mug-pc.png", "马克杯/文件堆 × 显示器键盘")
crop("390", union([g["lamp_shade"], g["lamp_pole"], g["mug"]], 10), 6, "z390-lamp.png", "390 台灯（灯罩与灯杆）")
crop("390", union([g["window"], g["curtains"][-1], g["clock"] and {"x": clk["clockBBoxWithStroke"]["x"], "y": clk["clockBBoxWithStroke"]["y"], "w": clk["clockBBoxWithStroke"]["w"], "h": clk["clockBBoxWithStroke"]["h"]}], 8), 5, "z390-window-clock.png", "窗/右窗帘 × 挂钟")
crop("390", union([g["aqua"], g["clock"] and {"x": clk["clockBBoxWithStroke"]["x"], "y": clk["clockBBoxWithStroke"]["y"], "w": clk["clockBBoxWithStroke"]["w"], "h": clk["clockBBoxWithStroke"]["h"]}, g["board_outer"]], 8), 5, "z390-wall-right.png", "挂钟/鱼缸/公告板 互穿")
crop("390", union([g["fridge"], g["plant_pot"]] + g["plant_leaf"], 8), 5, "z390-ground-left.png", "冰箱/绿植 贴地")
# FAB 网格 × 饮水机 / 地毯 / 角标
f2 = M["fixes"]["2_fab_grid"]["390"]
crop("390", union([f2["grid"], g["cooler"]], 10), 4, "z390-fabs-cooler.png", "FAB 2×2 × 饮水机")
crop("390", union([f2["grid"], g["rug_outer"]], 10), 4, "z390-fabs-rug.png", "FAB 2×2 × 地毯右上角")
crop("390", union([f2["grid"]], 6), 8, "z390-fab-badges.png", "FAB 角标是否收进 44px 圆")
crop("390", union([g["worker"]], 10), 8, "z390-worker-pixels.png", "精灵 NEAREST 整数倍（人物）")
crop("390", union([g["cooler"]], 10), 8, "z390-cooler-pixels.png", "精灵 NEAREST 整数倍（饮水机）")

print("=== 375 ===")
g = G["375"]
f1 = M["fixes"]["1_lamp_x_curtain"]["375"]
crop("375", union([f1["lampShade"], f1["rightCurtain"], f1["window"]], 10), 4, "z375-lamp-curtain.png", "375 台灯罩 × 右窗帘（4×）")
crop("375", union([f1["lampShade"], g["pc"], g["lamp_pole"]], 10), 6, "z375-lamp-monitor.png", "375 台灯罩/灯杆 × 显示器")
clk375 = M["layout"]["375_clock_x_rightCurtain"]
crop("375", union([clk375["clockBBox"], clk375["rightCurtain"]], 8), 8, "z375-clock-curtain.png", "375 挂钟描边 × 右窗帘")
f2 = M["fixes"]["2_fab_grid"]["375"]
crop("375", union([f2["grid"], g["cooler"], g["rug_outer"]], 10), 4, "z375-fabs-rug-cooler.png", "375 FAB 网格 × 饮水机/地毯")
crop("375", union([g["catbed_outline"], g["catbed_rim"]] + g["desk_legs"], 12), 8, "z375-catbed.png", "375 猫窝贴地 + 桌腿")
crop("375", union([g["cooler"], g["fridge"], g["plant_pot"]], 8), 4, "z375-ground.png", "375 饮水机/冰箱/绿植 贴地")
crop("375", union([g["worker"]], 10), 8, "z375-worker-pixels.png", "375 精灵整数倍")

print("=== 1280 ===")
g = G["1280"]
lamp = M["layout"]["lampShort_1280"]
crop("1280", union([lamp["shade"], lamp["pole"], lamp["pc"]], 12), 6, "z1280-lamp-monitor.png", "1280 灯罩悬浮黄块 + 灯杆被显示器吃掉")
crop("1280", union([g["catbed_outline"], g["catbed_rim"]] + g["desk_legs"], 12), 8, "z1280-catbed.png", "1280 猫窝")
f2 = M["fixes"]["2_fab_grid"]["1280"]
crop("1280", union([f2["grid"], {"x": g["rug_outer"]["x"] + g["rug_outer"]["w"] - 60, "y": g["rug_outer"]["y"] + 40, "w": 60, "h": g["rug_outer"]["h"] - 40}], 10), 4, "z1280-fabs-rug.png", "1280 FAB × 地毯右缘（4×）")
clk = M["fixes"]["5_projector_clock"].get("390")
crop("1280", union([g["window"], g["curtains"][-1]], 10), 4, "z1280-window-curtain.png", "1280 窗/右窗帘（4×）")
crop("1280", {"x": g["clock"]["cx"] - g["clock"]["r"] - 14, "y": g["clock"]["cy"] - g["clock"]["r"] - 14, "w": 2 * g["clock"]["r"] + 28, "h": 2 * g["clock"]["r"] + 28}, 8, "z1280-clock.png", "1280 挂钟（8×）")
app = M["layout"]["1280"]["app"]
crop("1280", {"x": app["x"] + app["w"] - 40, "y": app["y"] + 560, "w": 240, "h": 160}, 8, "z1280-right-blank.png", "1280 右侧空白（app 右缘）")
crop("1280", union([g["worker"]], 10), 6, "z1280-worker-pixels.png", "1280 精灵整数倍")

print("=== 老板结算 / 飘字 ===")
# 老板结果：D04 截图，面板底部结果行
crop_abs("D04-boss-result-390.png", {"x": 28, "y": 590, "w": 335, "h": 90}, 4, "z-boss-result.png", "老板结算结果行（+90）")
crop_abs("A02-float-text-390.png", {"x": 130, "y": 330, "w": 130, "h": 60}, 6, "z-float-text.png", "飘字可读性（15px 白字+深描边）")
crop_abs("A10-boss-result-390.png", {"x": 28, "y": 560, "w": 335, "h": 120}, 4, "z-boss-result-newbie.png", "老板结算（新手保护文案）")

json.dump(OUT, open(os.path.join(DIR, "crops.json"), "w"), ensure_ascii=False, indent=1)
print(f"\n共 {len(OUT)} 张裁切")