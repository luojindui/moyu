#!/usr/bin/env python3
# v1.0.7 修复复验量测：从真实渲染的 fillRect/drawImage/arc 记录 + DOM 量测里算“修复前 vs 修复后”
import json, os
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
EV = json.load(open(os.path.join(DIR, "evidence.json")))
OUT = {}


def canvas_of(tag):
    return EV["ops"][tag]["canvas"]


def rects(tag):
    ops = EV["ops"][tag]
    cx, cy = ops["canvas"]["x"], ops["canvas"]["y"]
    out = []
    for o in (ops["frame"] or []):
        if o[0] == "r":
            out.append({"x": cx + o[1], "y": cy + o[2], "w": o[3], "h": o[4], "c": o[5], "a": o[6]})
    return out


def arcs(tag):
    ops = EV["ops"][tag]
    cx, cy = ops["canvas"]["x"], ops["canvas"]["y"]
    out = []
    for o in (ops["frame"] or []):
        if o[0] == "a":
            out.append({"x": cx + o[1] - o[3], "y": cy + o[2] - o[3], "w": 2 * o[3], "h": 2 * o[3], "fill": o[4]})
    return out


def sprites(tag):
    ops = EV["ops"][tag]
    cx, cy = ops["canvas"]["x"], ops["canvas"]["y"]
    out = []
    for o in (ops["frame"] or []):
        if o[0] == "i":
            out.append({"name": o[9], "x": cx + o[5], "y": cy + o[6], "w": o[7], "h": o[8]})
    return out


def inter(a, b):
    if not a or not b:
        return None
    w = min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"])
    h = min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"])
    return {"w": round(w, 1), "h": round(h, 1), "area": round(max(0, w) * max(0, h), 1), "positive": w > 0.5 and h > 0.5}


def pick_rects(rs, color, wmin=0, wmax=1e9, hmin=0, hmax=1e9, ymin=-1e9, ymax=1e9):
    return [r for r in rs if r["c"] == color and wmin <= r["w"] <= wmax and hmin <= r["h"] <= hmax and ymin <= r["y"] <= ymax]


# ============ 1) FAB 网格 / 角标 / 饮水机遮挡 ============
fab = {}
for tag in ["v390", "v375", "v1280"]:
    ui = EV["ui"][tag]
    fabs = ui["fabs"]
    union = {
        "x": min(f["x"] for f in fabs), "y": min(f["y"] for f in fabs),
        "w": max(f["x"] + f["w"] for f in fabs) - min(f["x"] for f in fabs),
        "h": max(f["y"] + f["h"] for f in fabs) - min(f["y"] for f in fabs),
    }
    xs = sorted({round(f["x"], 1) for f in fabs})
    ys = sorted({round(f["y"], 1) for f in fabs})
    badges = []
    for f in fabs:
        for b in (f.get("badges") or []):
            badges.append({**b, "fab": f["id"], "btn": {"x": f["x"], "y": f["y"], "w": f["w"], "h": f["h"]}})
    badge_overlaps = []
    for i in range(len(badges)):
        for j in range(i + 1, len(badges)):
            o = inter(badges[i], badges[j])
            if o and o["positive"]:
                badge_overlaps.append({"a": badges[i]["cls"], "b": badges[j]["cls"], **o})
    rs = rects(tag)
    rug = next((r for r in rs if r["c"] == "#8a5f4a"), None)
    cooler = EV["geo"][tag].get("cooler")
    fab[tag] = {
        "canvas": ui["canvas"], "shop": ui["shop"], "hud": ui["hud"],
        "grid": union,
        "cols": len(xs), "rows": len(ys),
        "btnSizes": [(f["w"], f["h"]) for f in fabs],
        "gapsX": [round(xs[i + 1] - xs[i], 1) for i in range(len(xs) - 1)],
        "gapsY": [round(ys[i + 1] - ys[i], 1) for i in range(len(ys) - 1)],
        "badges": badges,
        "badgesInside": all(b["inside"] for b in badges),
        "badgeMaxProtrusionPx": round(max(
            [max(0, b["btn"]["x"] - b["x"]) for b in badges]
            + [max(0, (b["x"] + b["w"]) - (b["btn"]["x"] + b["btn"]["w"])) for b in badges]
            + [max(0, b["btn"]["y"] - b["y"]) for b in badges]
            + [max(0, (b["y"] + b["h"]) - (b["btn"]["y"] + b["btn"]["h"])) for b in badges]
        ), 1) if badges else None,
        "badgeOverlaps": badge_overlaps,
        "cooler": cooler,
        "gridXcooler": inter(union, cooler),
        "gridXrug": inter(union, rug),
    }
OUT["fab"] = fab

# ============ 2) 375/1280 台灯×窗帘 ============
lamp = {}
for tag in ["v390", "v375", "v1280"]:
    rs = rects(tag)
    cur = pick_rects(rs, "#9d4e4b")
    cur = sorted(cur, key=lambda r: r["x"])
    left_cur = cur[0] if len(cur) >= 1 else None
    right_cur = cur[-1] if len(cur) >= 2 else None
    shade_c = [r for r in pick_rects(rs, "#ffd76e", wmin=10, hmin=4) if r["w"] >= 20]
    shade = max(shade_c, key=lambda r: r["w"]) if shade_c else None
    glass = EV["geo"][tag].get("windowGlass")
    lamp[tag] = {
        "lampShade": shade, "leftCurtain": left_cur, "rightCurtain": right_cur, "windowGlass": glass,
        "lampXrightCurtain": inter(shade, right_cur),
        "lampXleftCurtain": inter(shade, left_cur),
        "curtainBottom": round(right_cur["y"] + right_cur["h"], 1) if right_cur else None,
        "shadeTop": round(shade["y"], 1) if shade else None,
        "shadeTopMinusCurtainBottom": round(shade["y"] - (right_cur["y"] + right_cur["h"]), 1) if (shade and right_cur) else None,
        "windowGlassBottom": round(glass["y"] + glass["h"], 1) if glass else None,
    }
OUT["lamp"] = lamp

# ============ 3) 公告板便签文字（dsf=1 像素量测） ============
rs1 = rects("v390dsf1")
sticky = (pick_rects(rs1, "#f3e27a") or [None])[0]
board_outer = (pick_rects(rs1, "#5f4529") or [None])[0]
outline = None
for r in pick_rects(rs1, "#262b42"):
    if board_outer and abs(r["w"] - (board_outer["w"] + 0.12 * 48)) < 6 and abs(r["h"] - (board_outer["h"] + 0.12 * 48)) < 6:
        outline = r
im = Image.open(os.path.join(DIR, "D01-fix-390-dsf1.png")).convert("RGB")
text_bbox = None
overflow = {"above": 0, "right": 0}
if sticky:
    def text_px(r, g, b):
        # 文字 #3a3020 与其 55% 描边混合（暖深棕）——排除浅棕底板/灰线/深蓝描边
        return (r + g + b) < 420 and 80 <= r <= 200 and 60 <= g <= 190 and 30 <= b <= 110 and r > g + 5

    sx0, sy0 = int(sticky["x"]), int(sticky["y"])
    sx1, sy1 = int(sticky["x"] + sticky["w"]), int(sticky["y"] + sticky["h"])
    pts = []
    for y in range(max(0, sy0 + 1), min(im.height, sy1 - 1)):
        for x in range(max(0, sx0 + 1), min(im.width, sx1 - 1)):
            r, g, b = im.getpixel((x, y))
            if text_px(r, g, b):
                pts.append((x, y))
    if pts:
        text_bbox = {"x": min(p[0] for p in pts), "y": min(p[1] for p in pts),
                     "x1": max(p[0] for p in pts) + 1, "y1": max(p[1] for p in pts) + 1}
    # 出框判定：便签上方 8px / 右侧 8px 的带内是否还有文字像素（描边混合色）
    # 出框带只认“文字核心色”（r<90）：排除板框 #5f4529(95,69,41) 的误报
    def core_px(r, g, b):
        # 文字核心 #3a3020(58,48,32)：sum<200、b<70；排除墙 #454c6e(b=110)、板框 #5f4529(95,69,41)、描边 #262b42(b=66,r=38)
        return (r + g + b) < 200 and 40 <= r < 90 and b < 70
    for y in range(max(0, sy0 - 8), sy0):
        for x in range(max(0, sx0), min(im.width, sx1)):
            r, g, b = im.getpixel((x, y))
            if core_px(r, g, b):
                overflow["above"] += 1
    for y in range(max(0, sy0), min(im.height, sy1)):
        for x in range(sx1, min(im.width, sx1 + 8)):
            r, g, b = im.getpixel((x, y))
            if core_px(r, g, b):
                overflow["right"] += 1
OUT["note"] = {
    "sticky": sticky, "boardOuter": board_outer, "boardOutline": outline, "textBBox": text_bbox,
    "textTopVsStickyTop": round(text_bbox["y"] - sticky["y"], 1) if (text_bbox and sticky) else None,
    "textRightVsStickyRight": round(text_bbox["x1"] - (sticky["x"] + sticky["w"]), 1) if (text_bbox and sticky) else None,
    "textRightVsBoardOutlineRight": round(text_bbox["x1"] - (outline["x"] + outline["w"]), 1) if (text_bbox and outline) else None,
    "stickyRightVsBoardOutlineRight": round((sticky["x"] + sticky["w"]) - (outline["x"] + outline["w"]), 1) if (sticky and outline) else None,
    "overflowPixels": overflow,
    "text": "见截图 D01-fix-390-dsf1.png",
}

# ============ 4) 投影仪×挂钟 ============
rs390 = rects("v390")
proj = pick_rects(rs390, "#6f7488")
proj_body = max(proj, key=lambda r: r["w"]) if proj else None
clock_arc = None
for a in arcs("v390"):
    if a["fill"] == "#e8e2d0":
        clock_arc = a
OUT["projector"] = {"projectorBody": proj_body, "clockArc": clock_arc, "overlap": inter(proj_body, clock_arc)}

# ============ 5) 猫窝 / 猫 ============
bed_outline = None
for r in pick_rects(rs390, "#262b42"):
    if abs(r["w"] - 1.5 * 48) < 8 and abs(r["h"] - 0.8 * 48) < 8 and r["y"] > 300:
        bed_outline = r
legs = pick_rects(rs390, "#6d5238")
fur = pick_rects(rs390, "#f0d8b8")
ground_page = canvas_of("v390")["y"] + EV["geo"]["v390"]["groundY"]
leg_overlaps = [o for o in (inter(bed_outline, l) for l in legs) if o and o["positive"]]
OUT["catbed"] = {
    "bedOutline": bed_outline, "legs": legs, "catFurRects": len(fur),
    "legOverlaps": leg_overlaps,
    "bedBottomVsGroundPx": round((bed_outline["y"] + bed_outline["h"]) - ground_page, 1) if bed_outline else None,
}

# ============ 6) 马克杯 × 显示器键盘 ============
mug = (pick_rects(rs390, "#ddd6c6") or [None])[0]
pc = EV["geo"]["v390"].get("pc")
OUT["mug"] = {"mug": mug, "pc": pc, "overlap": inter(mug, pc)}

# ============ 7) 不回归检查 ============
reg = {}
for tag in ["v390", "v375", "v1280"]:
    g = EV["geo"][tag]
    cv = canvas_of(tag)
    worker, desk = g.get("worker"), g.get("desk")
    rs = rects(tag)
    floor = next((r for r in rs if r["c"] == "#6a584a"), None)
    reg[tag] = {
        "workerBottomVsDeskBottom": round((worker["y"] + worker["h"]) - (desk["y"] + desk["h"]), 1) if (worker and desk) else None,
        "coolerBottomVsGround": round((g["cooler"]["y"] + g["cooler"]["h"]) - (cv["y"] + g["groundY"]), 1) if g.get("cooler") else None,
        "floorRatio": round(floor["h"] / cv["h"], 3) if floor else None,
        "groundY": round(g["groundY"], 1),
    }
OUT["regressions"] = reg

# ============ 修复前（来自 play-reviewer-2 在 v1.0.6 的精确量测 / lead 转述） ============
BEFORE = {
    "lamp375ShadeXRightCurtain": "31×16px（占灯罩 91.2%）",
    "fabXcooler": {"v390": 1085, "v375": 2114, "v1280": 448},
    "bossResultVisibleMs": 261.9,
    "badgeOutOfButtonPx": 5.9,
    "noteTextTopOvershootPx": 1.5,
    "noteTextRightOvershootPx": 2.0,
    "projectorXclockPx": 1.1,
    "catbedFloatPx": 2.0,
    "catbedLegOverlapPx": 1.5,
    "mugXkeyboard": "17×22px",
}
OUT["before"] = BEFORE
json.dump(OUT, open(os.path.join(DIR, "metrics-fix.json"), "w"), ensure_ascii=False, indent=1)

# ---------- 打印摘要 ----------
print("== FAB 网格 / 角标 / 饮水机 ==")
for tag, v in fab.items():
    print(f"  {tag}: grid={v['grid']} cols={v['cols']} rows={v['rows']} sizes={sorted(set(v['btnSizes']))} "
          f"badgesInside={v['badgesInside']} badgeOverlaps={v['badgeOverlaps']}")
    print(f"        饮水机×FAB={v['gridXcooler']}  badges={[(b['cls'], b['text'], b['w'], b['h']) for b in v['badges']]}")
print("== 台灯×窗帘 ==")
for tag, v in lamp.items():
    print(f"  {tag}: shade={v['lampShade'] and {k: v['lampShade'][k] for k in ('x','y','w','h')}}")
    print(f"        灯罩×右窗帘={v['lampXrightCurtain']} 灯罩×左窗帘={v['lampXleftCurtain']}")
    print(f"        右窗帘底={v['curtainBottom']} 灯罩顶={v['shadeTop']} 差={v['shadeTopMinusCurtainBottom']}")
print("== 便签 ==")
print("  ", json.dumps({k: OUT['note'][k] for k in ('textTopVsStickyTop','textRightVsStickyRight','textRightVsBoardOutlineRight','stickyRightVsBoardOutlineRight','textBBox')}, ensure_ascii=False))
print("== 投影仪×挂钟 ==")
print("  ", OUT['projector']['overlap'], " proj=", OUT['projector']['projectorBody'], " clock=", OUT['projector']['clockArc'])
print("== 猫窝 ==")
print("  ", json.dumps({k: OUT['catbed'][k] for k in ('legOverlaps','bedBottomVsGroundPx','catFurRects','bedOutline')}, ensure_ascii=False))
print("== 马克杯 ==")
print("  ", OUT['mug']['overlap'])
print("== 不回归 ==")
print("  ", json.dumps(reg, ensure_ascii=False))
print("\nmetrics-fix.json 已生成")