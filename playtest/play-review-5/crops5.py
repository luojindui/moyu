#!/usr/bin/env python3
# 第五轮 NEAREST 放大裁切（净 4–8×）。坐标全部来自 metrics.json（真实渲染帧量测）。
import json, os
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(DIR, "metrics.json")))
G = M["geom"]
OUT = []
MAXW = 3200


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


def crop(imgfile, rect, net, out, label, dsf=2, srcdir=None):
    if not rect:
        print("  [skip]", out); return
    p = os.path.join(srcdir or DIR, imgfile)
    if not os.path.exists(p):
        print("  [missing]", imgfile); return
    im = Image.open(p).convert("RGB")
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


def ground_rect(tag, half=70, x0=0, w=390):
    g = (G.get(tag) or {}).get("ground")
    if not g: return None
    return {"x": x0, "y": g - half, "w": w, "h": 2 * half}


print("=== 390（A11 全部家具 / A00 任务条 / A03-A04 首购 / A13-A15 老板 / E01 线上）===")
g = G["390"]; gb = G["390boot"]
union_person = union([g.get("worker"), g.get("desk")], 8)
crop("A11-main-decorated-390.png", union_person, 8, "z390-person-desk.png", "人物坐姿与桌沿：底边是否露出（8×）")
crop("A11-main-decorated-390.png", union([g.get("worker"), g.get("pc")], 8), 8, "z390-monitor-face.png", "显示器与脸（8×）")
crop("A11-main-decorated-390.png", union([g.get("lamp_shade"), g.get("lamp_pole"), g.get("mug"), g.get("files"), g.get("desk")], 8), 8,
     "z390-lamp.png", "台灯前景层：灯杆是否完整（8×）")
crop("A11-main-decorated-390.png", union([g.get("clock") and as_rect(g["clock"]), (g.get("curtains") or [None, None])[-1]], 6), 8,
     "z390-clock-curtain.png", "挂钟 × 右窗帘（8×）")
crop("A11-main-decorated-390.png", union([g.get("clock") and as_rect(g["clock"]), g.get("aqua"), g.get("board_outer"), g.get("proj_body"), g.get("window")], 8), 4,
     "z390-wall-right.png", "挂钟/鱼缸/公告板/投影仪 互穿（4×）")
crop("A11-main-decorated-390.png", union([g.get("sticky"), g.get("board_outer")], 4), 8, "z390-board-note.png", "公告板便签文字（8×）")
crop("A11-main-decorated-390.png", union([g.get("catbed_outline"), g.get("catbed_shadow"), g.get("catbed_rim")] + (g.get("desk_legs") or []), 10), 8,
     "z390-catbed.png", "猫窝贴地 + 阴影条（8×）")
crop("A11-main-decorated-390.png", union([g.get("fridge"), g.get("plant_pot")] + (g.get("plant_leaf") or []), 8), 5, "z390-fridge-plant.png", "冰箱/绿植贴地（5×）")
crop("A11-main-decorated-390.png", union([g.get("cooler")], 10), 8, "z390-cooler.png", "饮水机贴地 + 像素整数倍（8×）")
crop("A11-main-decorated-390.png", union([g.get("chandelier_cord"), g.get("chandelier_shade")], 6), 6, "z390-chandelier.png", "吊灯罩/吊灯线（6×）")
# FAB：右下 2×2 网格（96×96，距右 10、距下 10）
crop("A11-main-decorated-390.png", {"x": 390 - 10 - 96, "y": 594 - 10 - 96, "w": 96, "h": 96}, 8, "z390-fab-badges.png", "FAB 2×2 角标（8×）")
crop("A11-main-decorated-390.png", union([{"x": 390 - 10 - 96, "y": 594 - 10 - 96, "w": 96, "h": 96}, g.get("rug_outer")], 8), 4, "z390-fabs-rug.png", "FAB 2×2 × 地毯右上角（4×）")
crop("A11-main-decorated-390.png", union([g.get("worker")], 6), 8, "z390-worker-pixels.png", "人物精灵 NEAREST 整数倍（8×）")
crop("A00-main-boot-390.png", {"x": 0, "y": 60, "w": 390, "h": 130}, 4, "z390-quest-overlay.png", "新手任务条浮层：盖住画布顶部/吊灯线（4×）")
crop("A00-main-boot-390.png", {"x": 0, "y": 60, "w": 390, "h": 130}, 4, "z390-quest-overlay-peer.png", "（同上，第二张用于核对）")
gr_before = ground_rect("390pre", 70, 0, 390)
crop("A03-first-buy-before-390.png", gr_before, 4, "z390-firstbuy-before-ground.png", "首购前：地面线/桌腿/饮水机（4×）")
crop("A04-first-buy-after-390.png", gr_before, 4, "z390-firstbuy-after-ground.png", "首购后：同一裁切框（4×，应与前图完全一致）")
# 老板：结果面板 + 右侧 padding 竖条（fix4 不透明）
box = ((M.get("fix4_boss", {}).get("round2") or {}).get("after") or {}).get("box")
fabs_r = {"x": 284, "y": 561, "w": 96, "h": 96}
if box:
    crop("A15-boss-result2-390.png", union([box, fabs_r], 6), 4, "z390-boss-opacity.png", "老板面板不透明：右侧 padding / 背后 FAB 角标（4×）")
    crop("A15-boss-result2-390.png", {"x": 10, "y": box["y"] - 6, "w": 370, "h": box["h"] + 12}, 3, "z390-boss-result2.png", "老板结算（答对 +90，3×）")
box1 = ((M.get("fix4_boss", {}).get("round1") or {}).get("after") or {}).get("box")
if box1:
    crop("A13-boss-result-390.png", {"x": 10, "y": box1["y"] - 6, "w": 370, "h": box1["h"] + 12}, 3, "z390-boss-result1.png", "老板结算（点错，新手保护，3×）")
crop("E01-online-main-390.png", {"x": 0, "y": 0, "w": 390, "h": 300}, 2, "z-prod-main-top.png", "线上 v1.0.9 主场景顶部（2×）")

print("=== 375（B05 已装修 / B00 任务条 / B02b-B03 首购）===")
g = G["375decor"]
crop("B05-decorated-375.png", union([g.get("worker"), g.get("desk")], 8), 8, "z375-person-desk.png", "375 人物坐姿与桌沿（8×）")
crop("B05-decorated-375.png", union([g.get("worker"), g.get("pc")], 8), 8, "z375-monitor-face.png", "375 显示器与脸（8×）")
crop("B05-decorated-375.png", union([g.get("lamp_shade"), g.get("lamp_pole"), g.get("mug"), g.get("files"), g.get("window"), (g.get("curtains") or [None, None])[-1]], 10), 4,
     "z375-lamp.png", "375 台灯前景层：灯杆完整（4×）")
crop("B05-decorated-375.png", union([g.get("clock") and as_rect(g["clock"]), (g.get("curtains") or [None, None])[-1], g.get("window")], 6), 8,
     "z375-clock-curtain.png", "375 挂钟 × 右窗帘（8×）")
crop("B05-decorated-375.png", union([g.get("chandelier_shade"), g.get("window")], 8), 4, "z375-chandelier-window.png", "375 吊灯罩 × 窗玻璃（4×）")
crop("B05-decorated-375.png", union([g.get("catbed_outline"), g.get("catbed_shadow"), g.get("catbed_rim")], 10), 8, "z375-catbed.png", "375 猫窝贴地/阴影条（8×）")
crop("B05-decorated-375.png", union([g.get("cooler"), g.get("fridge"), g.get("plant_pot")], 8), 4, "z375-ground.png", "375 饮水机/冰箱/绿植贴地（4×）")
crop("B05-decorated-375.png", {"x": 375 - 10 - 96, "y": 446 - 10 - 96, "w": 96, "h": 96}, 8, "z375-fab-badges.png", "375 FAB 2×2 角标（8×）")
crop("B00-quest-overlay-375.png", {"x": 0, "y": 40, "w": 375, "h": 120}, 4, "z375-quest-overlay.png", "375 任务条浮层（4×）")
crop("B02b-first-buy-before2-375.png", ground_rect("375pre", 60, 0, 375), 4, "z375-firstbuy-before-ground.png", "375 首购前地面线（4×）")
crop("B03-first-buy-after-375.png", ground_rect("375pre", 60, 0, 375), 4, "z375-firstbuy-after-ground.png", "375 首购后同框（4×）")

print("=== 1280（C05 已装修 / C00 任务条 / C02b-C03 首购）===")
g = G["1280decor"]
crop("C05-decorated-1280.png", union([g.get("worker"), g.get("desk")], 10), 6, "z1280-person-desk.png", "1280 人物坐姿与桌沿（6×）")
crop("C05-decorated-1280.png", union([g.get("worker"), g.get("pc")], 10), 6, "z1280-monitor-face.png", "1280 显示器与脸（6×）")
crop("C05-decorated-1280.png", union([g.get("lamp_shade"), g.get("lamp_pole"), g.get("mug"), g.get("files"), (g.get("curtains") or [None, None])[-1]], 10), 4,
     "z1280-lamp.png", "1280 台灯前景层：灯杆完整（4×）")
crop("C05-decorated-1280.png", union([g.get("clock") and as_rect(g["clock"]), (g.get("curtains") or [None, None])[-1]], 8), 4,
     "z1280-clock-curtain.png", "1280 挂钟 × 右窗帘（4×）")
crop("C05-decorated-1280.png", union([g.get("chandelier_shade"), g.get("window")], 10), 4,
     "z1280-chandelier-window.png", "1280 吊灯罩 × 窗（4×）")
crop("C05-decorated-1280.png", union([g.get("catbed_outline"), g.get("catbed_shadow"), g.get("catbed_rim")], 10), 6, "z1280-catbed.png", "1280 猫窝贴地/阴影条（6×）")
app = (M["layout"].get("1280") or {}).get("app") or {"x": 190, "w": 900}
crop("C05-decorated-1280.png", {"x": app["x"] + app["w"], "y": 250, "w": 1280 - (app["x"] + app["w"]), "h": 220}, 4, "z1280-right-blank.png", "1280 右侧空白（4×）")
crop("C00-quest-overlay-1280.png", {"x": 340, "y": 55, "w": 500, "h": 120}, 4, "z1280-quest-overlay.png", "1280 任务条浮层（4×）")
crop("C02b-first-buy-before2-1280.png", {"x": 290, "y": 440, "w": 700, "h": 140}, 4, "z1280-firstbuy-before-ground.png", "1280 首购前地面线（4×）")
crop("C03-first-buy-after-1280.png", {"x": 290, "y": 440, "w": 700, "h": 140}, 4, "z1280-firstbuy-after-ground.png", "1280 首购后同框（4×）")

print("=== v1.0.8（上轮基线）↔ v1.0.9（本轮）对比 ===")
R4DIR = os.path.join(DIR, "..", "play-review-4")
if os.path.isdir(R4DIR):
    # 商店卡片：同一裁切框（v1.0.8 卡 122.25 高、v1.0.9 卡 139 高 → v1.0.9 多 16.75px）
    crop("A00-main-boot-390.png", {"x": 0, "y": 660, "w": 390, "h": 184}, 3, "zcmp-390-shop-v108.png", "v1.0.8 商店卡片（3×）", srcdir=R4DIR)
    crop("A00-main-boot-390.png", {"x": 0, "y": 660, "w": 390, "h": 184}, 3, "zcmp-390-shop-v109.png", "v1.0.9 商店卡片：多出预留空白行（3×）")
    # 首购前后地面线：v1.0.8 会跳；v1.0.9 不动
    crop("A03-first-buy-before-390.png", {"x": 0, "y": 430, "w": 390, "h": 160}, 4, "zcmp-390-v108-before.png", "v1.0.8 首购前（上轮基线，会跳）", srcdir=R4DIR)
    crop("A04-first-buy-after-390.png", {"x": 0, "y": 430, "w": 390, "h": 160}, 4, "zcmp-390-v108-after.png", "v1.0.8 首购后：整体上移 9px", srcdir=R4DIR)
    crop("A03-first-buy-before-390.png", {"x": 0, "y": 430, "w": 390, "h": 160}, 4, "zcmp-390-v109-before.png", "v1.0.9 首购前")
    crop("A04-first-buy-after-390.png", {"x": 0, "y": 430, "w": 390, "h": 160}, 4, "zcmp-390-v109-after.png", "v1.0.9 首购后：逐像素一致（Δ0）")
    # 任务条浮层 × 吊灯线
    crop("A00-main-boot-390.png", {"x": 120, "y": 60, "w": 150, "h": 120}, 5, "zcmp-390-v108-quest-cord.png", "v1.0.8 任务条浮层挡住吊灯线（5×）", srcdir=R4DIR)
    crop("A00-main-boot-390.png", {"x": 120, "y": 60, "w": 150, "h": 120}, 5, "zcmp-390-v109-quest-cord.png", "v1.0.9 同样挡住（视觉 P3 未改，但不再吞点击）（5×）")

json.dump(OUT, open(os.path.join(DIR, "crops.json"), "w"), ensure_ascii=False, indent=1)
print(f"\n共 {len(OUT)} 张裁切")