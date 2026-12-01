#!/usr/bin/env python3
# 裁切 + NEAREST 放大（评审要求：关键区域裁切后放大 3-4 倍再看）
# 输入：evidence.json（play.mjs 产出，含真实绘制几何/UI 量测）
# 输出：play-review/zoom-*.png + crops.json
import json
import os
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
EV = json.load(open(os.path.join(DIR, "evidence.json")))
shots = {s["file"]: s for s in EV.get("shots", [])}
listed = []


def img(name):
    return Image.open(os.path.join(DIR, name)).convert("RGB")


def union(rects, pad=12):
    rs = [r for r in rects if r]
    if not rs:
        return None
    x0 = min(r["x"] for r in rs) - pad
    y0 = min(r["y"] for r in rs) - pad
    x1 = max(r["x"] + r["w"] for r in rs) + pad
    y1 = max(r["y"] + r["h"] for r in rs) + pad
    return {"x": max(0, x0), "y": max(0, y0), "w": x1 - max(0, x0), "h": y1 - max(0, y0)}


def crop_zoom(src, rect, dsf, zoom, out, label, max_w=1500):
    """rect 为 CSS 页面坐标；zoom 为相对 CSS 的最终放大倍数（含 dsf 的贡献）"""
    im = img(src)
    if rect is None:
        print(f"  [skip] {label}: 无区域")
        return
    x = round(rect["x"] * dsf)
    y = round(rect["y"] * dsf)
    w = max(2, round(rect["w"] * dsf))
    h = max(2, round(rect["h"] * dsf))
    x = max(0, min(x, im.width - 2))
    y = max(0, min(y, im.height - 2))
    w = min(w, im.width - x)
    h = min(h, im.height - y)
    c = im.crop((x, y, x + w, y + h))
    factor = max(1, int(round(zoom / dsf)))
    if c.width * factor > max_w:
        factor = max(1, int(max_w / c.width))
    out_im = c.resize((c.width * factor, c.height * factor), Image.NEAREST)
    out_im.save(os.path.join(DIR, out))
    listed.append({"file": out, "source": src, "rectCSS": rect, "netZoom": dsf * factor, "pixels": [out_im.width, out_im.height], "label": label})
    print(f"  {out}  {out_im.width}x{out_im.height}  net {dsf*factor}x CSS  {label}")


def canvas_region(ui, pad=0):
    c = ui["canvas"]
    return {"x": c["x"], "y": c["y"], "w": c["w"], "h": c["h"]}


def geo_zone(geo, names, pad=14):
    return union([geo.get(n) for n in names], pad)


def ground_strip(geo, ui, above=26, below=54):
    c = ui["canvas"]
    gy = geo["groundY"] + c["y"]
    return {"x": c["x"], "y": gy - above, "w": c["w"], "h": above + below}


def add_common(shot_name, dsf, ui, geo, tag):
    # ① 人物与桌子交界 / ② 显示器与人脸 / ④ 桌面与道具底边
    crop_zoom(shot_name, geo_zone(geo, ["worker", "desk", "pc", "lamp"]), dsf, 4, f"zoom-{tag}-person-desk-pc.png", f"{tag} 人物+桌+显示器(4x)")
    crop_zoom(shot_name, ground_strip(geo, ui, 26, 54), dsf, 4, f"zoom-{tag}-floor-contact.png", f"{tag} 地面接触带(4x)")
    # ③ 右侧/左侧道具与墙饰互压
    crop_zoom(shot_name, geo_zone(geo, ["cooler", "fridge", "catbed", "aquarium", "clock", "board"]), dsf, 3, f"zoom-{tag}-right-props.png", f"{tag} 右侧道具+墙饰(3x)")
    crop_zoom(shot_name, geo_zone(geo, ["plant", "rug", "fridge"]), dsf, 3, f"zoom-{tag}-left-props.png", f"{tag} 左侧道具(3x)")
    crop_zoom(shot_name, geo_zone(geo, ["windowGlass", "board", "clock", "aquarium", "projector", "lamp"]), dsf, 2.5, f"zoom-{tag}-wall-decor.png", f"{tag} 墙面装饰(2.5x)")
    # UI
    for extra, fname, lab in [("hud", f"zoom-{tag}-hud.png", f"{tag} HUD(3x)"),
                              ("fabBox", f"zoom-{tag}-fabs.png", f"{tag} 右下悬浮入口(3x)"),
                              ("shop", f"zoom-{tag}-shop.png", f"{tag} 商店(3x)")]:
        r = ui.get(extra)
        if r:
            crop_zoom(shot_name, r, dsf, 3, fname, lab)


# ---------------- 390 主视口 ----------------
ui390 = EV["ui"].get("v390_newbie", {})
geo390n = EV["geo"].get("v390_newbie", {})
if "A01-main-newbie-390.png" in shots:
    add_common("A01-main-newbie-390.png", 2, ui390, geo390n, "390-newbie")

ui390d = EV["ui"].get("v390_afterReload", {})
geo390d = EV["geo"].get("v390_dsf1", {})
if "A10-main-decorated-390.png" in shots:
    # 装修后场景的 UI/几何都在 dsf=1 那一轮测得（CSS 坐标一致）
    add_common("A10-main-decorated-390.png", 2, EV["ui"].get("v390_afterReload", {}), geo390d, "390-decor")

if "A10-main-decorated-390.png" in shots and geo390d:
    g = geo390d
    src = "A10-main-decorated-390.png"
    # 用 dsf=2 的装修后截图 + dsf=1 测得的几何（同 CSS 坐标）
    crop_zoom(src, geo_zone(g, ["worker", "desk", "pc", "lamp"]), 2, 4, "zoom-390decor-person-desk-pc.png", "390装修后 人物+桌+显示器(4x)")
    crop_zoom(src, ground_strip(g, ui390d if ui390d else ui390), 2, 3, "zoom-390decor-floor-contact.png", "390装修后 地面接触带(3x)")
    crop_zoom(src, geo_zone(g, ["cooler", "fridge", "catbed", "aquarium", "clock", "board"]), 2, 3, "zoom-390decor-right-props.png", "390装修后 右侧道具+墙饰(3x)")
    crop_zoom(src, geo_zone(g, ["plant", "rug", "fridge"]), 2, 3, "zoom-390decor-left-props.png", "390装修后 左侧道具(3x)")
    crop_zoom(src, geo_zone(g, ["windowGlass", "board", "clock", "aquarium", "projector", "lamp"]), 2, 2.5, "zoom-390decor-wall-decor.png", "390装修后 墙面装饰(2.5x)")

if "A02-main-tap-combo-390.png" in shots:
    crop_zoom("A02-main-tap-combo-390.png", geo_zone(geo390n, ["worker", "desk"]), 2, 4, "zoom-390-combo-fx-worker.png", "390 连击飘字(4x)")
    crop_zoom("A02-main-tap-combo-390.png", EV["ui"].get("v390_newbie", {}).get("hud"), 2, 3, "zoom-390-combo-hud.png", "390 连击 HUD(3x)")

# 面板截图
PANEL_TARGETS = [
    ("A03-panel-cards-390.png", "cardsPanel", "390 今日摸鱼卡"),
    ("A05-panel-arcade-390.png", "arcadePanel", "390 摸鱼站"),
    ("A06-panel-team-colleagues-390.png", "teamPanel", "390 小队-同事"),
    ("A07-panel-team-decor-390.png", "teamDecor", "390 小队-工位"),
    ("A08-panel-team-decor-all8-390.png", "teamDecorAll", "390 小队-工位买齐"),
    ("A09-panel-journal-390.png", "journalPanel", "390 日报"),
    ("A11-panel-boss-choice-390.png", "bossPanel", "390 老板弹层"),
    ("A12-panel-boss-result-390.png", "bossResult", "390 老板结果"),
    ("A14-panel-boss-timeout-390.png", "bossTimeout", "390 老板超时中"),
    ("A16-panel-welcome-390.png", "welcomePanel", "390 欢迎回来"),
    ("B02-panel-arcade-375.png", "arcade375", "375 摸鱼站"),
    ("C02-panel-journal-1280.png", "journal1280", "1280 日报"),
]
for shot_name, key, label in PANEL_TARGETS:
    if shot_name not in shots:
        continue
    dsf = 2
    im = img(shot_name)
    # 面板区域由页面内读取（截图中白底外区域 = overlay），这里直接裁视口中心区域
    if "375" in shot_name:
        w, h = 375, 667
    elif "1280" in shot_name:
        w, h = 1280, 800
    else:
        w, h = 390, 844
    rect = {"x": 6, "y": max(0, h * 0.18), "w": w - 12, "h": min(h * 0.72, 640)}
    if "welcome" in shot_name:
        rect = {"x": w * 0.12, "y": h * 0.32, "w": w * 0.76, "h": h * 0.42}
    crop_zoom(shot_name, rect, dsf, 2, f"zoom-{key}.png", label)

# 375 / 1280 主视口
for tag, shot_name in [("375", "B01-main-375.png"), ("1280", "C01-main-1280.png")]:
    if shot_name not in shots:
        continue
    ui = EV["ui"].get(f"v{tag}", {})
    geo = EV["geo"].get(f"v{tag}", {})
    add_common(shot_name, 2, ui, geo, tag)

# dsf=1 像素分析用的 4x/8x 放大（证明精灵像素是整数倍、无糊边）
for tag, shot_name, zoom in [("390dsf1", "D01-pixel-390-dsf1.png", 4), ("1280dsf1", "D02-pixel-1280-dsf1.png", 4)]:
    if shot_name not in shots:
        continue
    ui = EV["ui"].get(f"v{tag}" if tag == "1280dsf1" else "v390_dsf1", {})
    geo = EV["geo"].get("v390_dsf1" if tag == "390dsf1" else "v1280_dsf1", {})
    if not ui or not geo:
        continue
    crop_zoom(shot_name, geo_zone(geo, ["worker"]), 1, zoom, f"zoom-{tag}-worker-pixels.png", f"{tag} 工人精灵像素({zoom}x)")
    crop_zoom(shot_name, geo_zone(geo, ["cooler"]), 1, zoom, f"zoom-{tag}-cooler-pixels.png", f"{tag} 饮水机像素({zoom}x)")
    crop_zoom(shot_name, geo_zone(geo, ["desk"]), 1, 3, f"zoom-{tag}-desk-edge.png", f"{tag} 桌子边缘(3x)")

json.dump(listed, open(os.path.join(DIR, "crops.json"), "w"), ensure_ascii=False, indent=1)
print(f"\n共输出 {len(listed)} 张放大裁切图")