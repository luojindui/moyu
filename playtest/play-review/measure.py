#!/usr/bin/env python3
# 像素级量测：精灵整数倍缩放 / 场景矩形抗锯齿 / 几何重叠 / 按钮与遮挡
# 依赖 evidence.json + dsf=1 截图（D01/D02）+ 精灵源图
import json
import os
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(DIR, "..", ".."))
SPR = os.path.join(ROOT, "public", "assets", "sprites")
EV = json.load(open(os.path.join(DIR, "evidence.json")))
OUT = {}


def load(name):
    return Image.open(os.path.join(DIR, name)).convert("RGB")


def src_sheet(name):
    return Image.open(os.path.join(SPR, name)).convert("RGBA")


def frame(sheet, col, row, f=16):
    return sheet.crop((col * f, row * f, (col + 1) * f, (row + 1) * f))


def px(im, x, y):
    return im.getpixel((x, y))


def close(c, t, tol=3):
    return all(abs(c[i] - t[i]) <= tol for i in range(3))


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def sprite_integer_check(tag, shot_name, ui_key, geo_key):
    """把渲染像素与「源精灵按整数倍 NEAREST 放大」逐像素比对。
    完全一致 => 整数倍缩放、无糊边。允许被后画的东西（桌子/显示器）遮挡的列/行。"""
    if geo_key not in EV["geo"]:
        return
    g = EV["geo"][geo_key]
    ui = EV["ui"].get(ui_key)
    if not ui:
        return
    im = load(shot_name)
    canvas = ui["canvas"]
    res = {"shot": shot_name, "canvas": canvas, "sprites": {}}
    checks = [
        ("worker", "worker-base", g.get("worker"), 16, [0, 1, 2, 3], [2, 5], "worker-0.png|worker-1.png|worker-2.png|worker-3.png"),
        ("computer", "computer-video", g.get("pc"), 5, [0, 1, 2, 3, 4], [0], "computer.png"),
        ("cooler", "watercooler-2", g.get("cooler"), 7, [0, 1, 2, 3, 4, 5, 6], [0], "watercooler.png"),
    ]
    for label, _sheet_key, rect, _f, cols, rows, files in checks:
        if not rect:
            res["sprites"][label] = {"error": "no rect"}
            continue
        x, y, w, h = round(rect["x"]), round(rect["y"]), round(rect["w"]), round(rect["h"])
        k = w / 16
        integer = abs(k - round(k)) < 1e-6
        k = int(round(k))
        crop = im.crop((x, y, x + w, y + h))
        # 遮挡范围：桌子（后画）盖住人物下半，显示器（后画）盖住人物右侧
        allowed_rows = h
        allowed_cols = w
        if label == "worker" and g.get("desk"):
            allowed_rows = max(4, int(round(g["desk"]["y"] - y)))
        if label == "worker" and g.get("pc"):
            allowed_cols = max(4, int(round(g["pc"]["x"] - x)))
        if label == "worker" and g.get("desk") and g["desk"]["x"] > x and g["desk"]["x"] < x + w:
            pass
        best = None
        for fname in files.split("|"):
            sheet = src_sheet(fname)
            for row in rows:
                for col in cols:
                    fr = frame(sheet, col, row)
                    up = fr.resize((16 * k, 16 * k), Image.NEAREST)
                    mism = 0
                    counted = 0
                    for yy in range(0, min(allowed_rows, h), 1):
                        for xx in range(0, min(allowed_cols, w), 1):
                            sp = up.getpixel((xx, yy))
                            if sp[3] != 255:
                                continue
                            counted += 1
                            rp = crop.getpixel((xx, yy))
                            if rp != sp[:3]:
                                mism += 1
                    if counted == 0:
                        continue
                    ratio = mism / counted
                    cand = {"file": fname, "row": row, "col": col, "k": k, "opaqueCompared": counted, "mismatch": mism, "mismatchRatio": round(ratio, 5)}
                    if best is None or ratio < best["mismatchRatio"]:
                        best = cand
        res["sprites"][label] = {"rect": {"x": x, "y": y, "w": w, "h": h}, "wOver16": k, "integerScale": integer, "allowedRows": allowed_rows, "allowedCols": allowed_cols, "best": best}
    OUT.setdefault("spriteInteger", {})[tag] = res


def aa_check(tag, shot_name, ui_key, geo_key):
    """dsf=1 截图上检查 Canvas 直边是否只有硬边（无 1px 抗锯齿过渡色）。
    取样点特意避开灯光锥/精灵/阴影等合法半透明覆盖。"""
    if geo_key not in EV["geo"]:
        return
    g = EV["geo"][geo_key]
    ui = EV["ui"].get(ui_key)
    if not ui:
        return
    im = load(shot_name)
    canvas = ui["canvas"]
    OUTLINE = hexrgb("#262b42")
    WALL = hexrgb("#454c6e")

    def classify(seq, expect):
        out = []
        for c in seq:
            hit = None
            for name, target in expect:
                if close(c, target, 2):
                    hit = name
                    break
            out.append(hit or ("other:" + str(c)))
        return out

    def scan_edge(pt, vec, n_before, n_after, expect, label):
        kinds = []
        cols = []
        for i in range(-n_before, n_after + 1):
            x = pt[0] + vec[0] * i
            y = pt[1] + vec[1] * i
            c = px(im, int(round(x)), int(round(y)))
            cols.append(c)
        kinds = classify(cols, expect)
        inter = sum(1 for k in kinds if str(k).startswith("other"))
        return {"point": list(pt), "dir": vec, "colors": cols, "sequence": kinds,
                "intermediateCount": inter,
                "verdict": "硬边（0 个中间色）" if inter == 0 else f"有 {inter} 个非调色板中间色"}

    res = {}
    desk = g.get("desk")
    fridge = g.get("fridge")
    cooler = g.get("cooler")
    # a) 桌子右边缘（左侧=桌面，右侧=墙；无灯锥/精灵覆盖）
    if desk:
        pt = [int(round(desk["x"] + desk["w"])), int(round(desk["y"] + desk["h"] * 0.5))]
        res["deskRightEdge"] = scan_edge(pt, (1, 0), 5, 5, [("outline", OUTLINE), ("surface", hexrgb("#8a6a4a")), ("wall", WALL)], "桌右边缘")
    # b) 桌子顶边（右端，上方=墙，下方=桌面高光/描边；无精灵覆盖）
    if desk:
        pt = [int(round(desk["x"] + desk["w"] - 8)), int(round(desk["y"]))]
        res["deskTopEdge"] = scan_edge(pt, (0, 1), 5, 5, [("outline", OUTLINE), ("desk", hexrgb("#a5825c")), ("desk", hexrgb("#8a6a4a")), ("wall", WALL)], "桌顶边")
    # c) 冰箱左边缘（x 极小，避光锥）：描边 → 冰箱白
    if fridge:
        pt = [int(round(fridge["x"])), int(round(fridge["y"] + fridge["h"] * 0.4))]
        res["fridgeLeftEdge"] = scan_edge(pt, (1, 0), 4, 4, [("outline", OUTLINE), ("body", hexrgb("#d8e3ea")), ("wall", WALL)], "冰箱左边缘")
    # d) 墙/地分界：在"没有道具的净空列"上检查 groundY-1=护墙板、groundY=砖缝
    trim = hexrgb("#2e334d")
    brick = hexrgb("#7a6656")
    gy = int(round(canvas["y"] + g["groundY"]))
    x0 = int(canvas["x"]) + 4
    x1 = int(canvas["x"] + canvas["w"]) - 4
    clean = 0
    bad = []
    for x in range(x0, x1, 2):
        above = px(im, x, gy - 1)
        below = px(im, x, gy)
        if close(above, trim, 2):
            clean += 1
            if not close(below, brick, 3) and not close(below, hexrgb("#6a584a"), 3) and not close(below, hexrgb("#7a6656"), 3):
                bad.append({"x": x, "below": below})
    res["wallFloorBoundary"] = {"groundYPage": gy, "cleanTrimColumns": clean, "scanned": int((x1 - x0) / 2),
                                "cleanRatio": round(clean / max(1, (x1 - x0) / 2), 3),
                                "columnsWithNonFloorBelow": bad[:5],
                                "verdict": "护墙板→地板单像素硬切" if not bad else "分界行有混色"}
    # e) 地板第一行是否为砖缝色（不是半色过渡）
    row = [px(im, x, gy) for x in range(x0, x1, 2)]
    ok = sum(1 for c in row if close(c, brick, 3) or close(c, hexrgb("#6a584a"), 3) or close(c, hexrgb("#7a6656"), 3))
    res["firstFloorRow"] = {"samples": len(row), "exactFloorPaletteRatio": round(ok / len(row), 3)}
    OUT.setdefault("aa", {})[tag] = res


def cooler_ground_pixel(tag, shot_name, ui_key, geo_key):
    """饮水机底边是否贴地：绘制矩形底边 vs 地面线，并看底边下方一行是不是地板色"""
    if geo_key not in EV["geo"]:
        return
    g = EV["geo"][geo_key]
    ui = EV["ui"].get(ui_key)
    if not ui or not g.get("cooler"):
        return
    im = load(shot_name)
    c = g["cooler"]
    bottom = int(round(c["y"] + c["h"]))
    ground = int(round(ui["canvas"]["y"] + g["groundY"]))
    x = int(round(c["x"] + c["w"] / 2))
    below = [px(im, x, yy) for yy in range(bottom, min(bottom + 10, ground + 6, im.height))]
    OUT.setdefault("coolerGround", {})[tag] = {"coolerRect": c, "spriteBottomPage": bottom, "groundPage": ground,
                                               "gapPx": ground - bottom, "gapU": round((ground - bottom) / (g.get("u") or 1), 3),
                                               "rowsBelowSprite": below}


def fab_overlaps():
    """右下 FAB / 商店 / HUD 与场景道具的重叠（页面坐标直接算）"""
    out = {}
    for tag in ["v390_newbie", "v375", "v1280"]:
        ui = EV["ui"].get(tag)
        geo = EV["geo"].get(tag)
        if not ui:
            continue
        fabs = ui.get("fabs") or []
        props = []
        if geo:
            for k in ["cooler", "fridge", "catbed", "worker", "desk", "pc", "aquarium"]:
                if geo.get(k):
                    props.append((k, geo[k]))
        rows = []
        for f in fabs:
            fr = {"x": f["x"], "y": f["y"], "w": f["w"], "h": f["h"]}
            for name, pr in props:
                w = min(fr["x"] + fr["w"], pr["x"] + pr["w"]) - max(fr["x"], pr["x"])
                h = min(fr["y"] + fr["h"], pr["y"] + pr["h"]) - max(fr["y"], pr["y"])
                if w > 0.5 and h > 0.5:
                    rows.append({"fab": f["id"], "prop": name, "overlapW": round(w, 1), "overlapH": round(h, 1)})
        out[tag] = {"fabs": [{k: f[k] for k in ["id", "x", "y", "w", "h", "radius"]} for f in fabs], "overlapsWithScene": rows,
                    "fabBottomGapToShop": round(ui["shop"]["y"] - max([f["y"] + f["h"] for f in fabs] or [0]), 1) if fabs else None,
                    "fabRightVsAppRight": round(ui["app"]["x"] + ui["app"]["w"] - max([f["x"] + f["w"] for f in fabs] or [0]), 1) if fabs else None}
    OUT["fabOverlap"] = out


def geometry_summary():
    g = {}
    for tag in ["v390_newbie", "v375", "v1280"]:
        geo = EV["geo"].get(tag)
        if not geo:
            continue
        g[tag] = {k: geo.get(k) for k in [
            "scale", "u", "groundY", "worker", "desk", "pc", "cooler", "fridge", "catbed", "plantPot", "aquarium", "board", "clock", "projector", "windowGlass", "lamp", "rug",
            "workerBottomBelowDeskBoard", "workerBottomBelowDeskBoardU", "workerSeatOverlapVu",
            "monitorOverlapWorker", "monitorOverlapWorkerU", "coolerBottomAboveGround", "coolerBottomAboveGroundU",
            "fridgeBottomVsGroundU", "catbedBottomVsGroundU", "plantBottomVsGroundU", "aquariumOnWall", "boardOnWall", "clockOnWall",
            "overlaps", "drawOrder", "contactShadowCount", "contactShadowSample"]}
    OUT["geometry"] = g


sprite_integer_check("390dsf1", "D01-pixel-390-dsf1.png", "v390_dsf1", "v390_dsf1")
sprite_integer_check("1280dsf1", "D02-pixel-1280-dsf1.png", "v1280_dsf1", "v1280_dsf1")
aa_check("390dsf1", "D01-pixel-390-dsf1.png", "v390_dsf1", "v390_dsf1")
aa_check("1280dsf1", "D02-pixel-1280-dsf1.png", "v1280_dsf1", "v1280_dsf1")
cooler_ground_pixel("390dsf1", "D01-pixel-390-dsf1.png", "v390_dsf1", "v390_dsf1")
fab_overlaps()
geometry_summary()

# 额外：把 play.mjs 的关键测量项汇总，方便写报告
keys = ["latency", "play", "boss", "panels", "stability", "version", "errors"]
OUT["fromEvidence"] = {k: EV.get(k) for k in keys}
OUT["uiCards"] = {k: {"shop": v.get("shop"), "cardHeightSet": v.get("cardHeightSet"), "hud": v.get("hud"), "canvas": v.get("canvas")}
                  for k, v in EV.get("ui", {}).items() if isinstance(v, dict)}
json.dump(OUT, open(os.path.join(DIR, "metrics.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: (list(v.keys()) if isinstance(v, dict) else None) for k, v in OUT.items()}, ensure_ascii=False, indent=1))
print("\nmetrics.json 已生成")