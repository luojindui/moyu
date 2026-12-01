#!/usr/bin/env python3
# 第三轮验收（v1.0.7）量测：从真实渲染帧的 draw-call 记录 + 真实截图 PNG 计算 7 项修复与互穿/贴地/像素一致性。
# 坐标：frames 里记录的矩形/文字/圆弧参数 = 画布内 CSS px；页面 CSS = canvas.x/y + 参数；设备像素 = CSS * dsf(2)
import json, os, math
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
EV = json.load(open(os.path.join(DIR, "evidence.json")))
SUPP = json.load(open(os.path.join(DIR, "supp.json")))

OUT = {"tags": {}, "fixes": {}, "pixels": {}, "notes": []}
WARN = []

def r1(v): return round(v, 1)
def r2(v): return round(v, 2)

class View:
    def __init__(self, tag, canvas, frame, image, vw):
        self.tag = tag
        self.canvas = canvas
        self.vw = vw
        self.image_path = os.path.join(DIR, image)
        self.im = Image.open(self.image_path).convert("RGB")
        self.dsf = self.im.width / vw
        self.ox = None
        self.oy = None
        self.rects = []
        self.arcs = []
        self.texts = []
        self.strokes = []
        self.sprites = []
        if frame:
            for o in frame:
                if o[0] == "r":
                    self.rects.append({"x": canvas["x"] + o[1], "y": canvas["y"] + o[2], "w": o[3], "h": o[4],
                                       "c": str(o[5]).lower(), "a": o[6]})
                elif o[0] == "a":
                    self.arcs.append({"cx": canvas["x"] + o[1], "cy": canvas["y"] + o[2], "r": o[3],
                                      "fill": str(o[4]).lower(), "stroke": str(o[5]).lower(), "lw": o[7]})
                elif o[0] == "t" or o[0] == "s":
                    self.texts.append({"kind": o[0], "text": o[1], "x": canvas["x"] + o[2], "y": canvas["y"] + o[3],
                                       "color": str(o[4]).lower(), "font": o[5]})
                elif o[0] == "i":
                    sx, sy, sw, sh, dx, dy, dw, dh = o[1:9]
                    self.sprites.append({"name": o[9], "sx": sx, "sy": sy, "sw": sw, "sh": sh,
                                         "x": canvas["x"] + dx, "y": canvas["y"] + dy, "w": dw, "h": dh, "a": o[10]})
        # 基准
        self.wall = self.first("r", c="#454c6e", x=canvas["x"], y=canvas["y"])
        self.floor = self.first("r", c="#6a584a", x=canvas["x"])
        self.floor_colors = [hex2rgb("#6a584a"), hex2rgb("#7a6656"), hex2rgb("#4c3f37")]
        self.desk = self.first("r", c="#8a6a4a")
        self.scale = r1(self.desk["w"] / 54.4) if self.desk else None
        self.u = 16 * self.scale if self.scale else None
        self.ground = self.floor["y"] if self.floor else None
        self.shop = None

    # ---------- 查找 ----------
    def first(self, kind="r", **kw):
        rs = self.find(kind, **kw)
        return rs[0] if rs else None

    def find(self, kind="r", c=None, w=None, h=None, x=None, y=None, wmin=None, wmax=None, hmin=None, hmax=None,
             xmin=None, xmax=None, ymin=None, ymax=None, amax=None, amin=None, tol=1.2, text=None):
        src = {"r": self.rects, "a": self.arcs, "i": self.sprites}.get(kind, [])
        out = []
        for o in src:
            if c is not None and o.get("c") != c: continue
            if text is not None and o.get("text") != text: continue
            if w is not None and abs(o["w"] - w) > tol: continue
            if h is not None and abs(o["h"] - h) > tol: continue
            if x is not None and abs(o["x"] - x) > tol: continue
            if y is not None and abs(o["y"] - y) > tol: continue
            if wmin is not None and o["w"] < wmin: continue
            if wmax is not None and o["w"] > wmax: continue
            if hmin is not None and o["h"] < hmin: continue
            if hmax is not None and o["h"] > hmax: continue
            if xmin is not None and o["x"] < xmin: continue
            if xmax is not None and o["x"] > xmax: continue
            if ymin is not None and o["y"] < ymin: continue
            if ymax is not None and o["y"] > ymax: continue
            if amax is not None and o.get("a", 1) > amax: continue
            if amin is not None and o.get("a", 1) < amin: continue
            out.append(o)
        return out

    def sprite(self, name_prefix):
        for s in self.sprites:
            if s["name"].startswith(name_prefix): return s
        return None

    def note_text(self):
        for t in self.texts:
            if t["kind"] == "t" and t["font"].endswith("px system-ui") and "bold 8px" in t["font"]:
                return t
        return self.texts[0] if self.texts else None

    # ---------- 像素 ----------
    def dev(self, css_x, css_y):
        ox = self.ox if self.ox is not None else self.canvas["x"] * self.dsf
        oy = self.oy if self.oy is not None else self.canvas["y"] * self.dsf
        return (int(round(ox + (css_x - self.canvas["x"]) * self.dsf)),
                int(round(oy + (css_y - self.canvas["y"]) * self.dsf)))

    def region_dev(self, rect, pad=0):
        x0, y0 = self.dev(rect["x"] - pad, rect["y"] - pad)
        x1, y1 = self.dev(rect["x"] + rect["w"] + pad, rect["y"] + rect["h"] + pad)
        x0 = max(0, x0); y0 = max(0, y0)
        x1 = min(self.im.width, x1); y1 = min(self.im.height, y1)
        return (x0, y0, x1, y1)

    def pixel(self, css_x, css_y):
        dx, dy = self.dev(css_x, css_y)
        if dx < 0 or dy < 0 or dx >= self.im.width or dy >= self.im.height: return None
        return self.im.getpixel((dx, dy))

    def mask_count(self, rect, color, tol=0):
        x0, y0, x1, y1 = self.region_dev(rect)
        n = 0
        cols = []
        for y in range(y0, y1):
            for x in range(x0, x1):
                p = self.im.getpixel((x, y))
                if all(abs(p[i] - color[i]) <= tol for i in range(3)):
                    n += 1; cols.append((x, y))
        return n, cols

    def mask_pred(self, rect, pred, pad=0):
        x0, y0, x1, y1 = self.region_dev(rect, pad)
        n = 0; pts = []
        for y in range(y0, y1):
            for x in range(x0, x1):
                if pred(self.im.getpixel((x, y))):
                    n += 1; pts.append((x, y))
        return n, pts

    def bbox_color(self, rect, color, tol=0, pad=0):
        x0, y0, x1, y1 = self.region_dev(rect, pad)
        xs = []; ys = []
        for y in range(y0, y1):
            for x in range(x0, x1):
                p = self.im.getpixel((x, y))
                if all(abs(p[i] - color[i]) <= tol for i in range(3)):
                    xs.append(x); ys.append(y)
        if not xs: return None
        return {"x": min(xs) / self.dsf, "y": min(ys) / self.dsf,
                "w": (max(xs) - min(xs) + 1) / self.dsf, "h": (max(ys) - min(ys) + 1) / self.dsf,
                "px": len(xs)}

    def bbox_pred(self, rect, pred, pad=0):
        x0, y0, x1, y1 = self.region_dev(rect, pad)
        xs = []; ys = []
        for y in range(y0, y1):
            for x in range(x0, x1):
                if pred(self.im.getpixel((x, y))):
                    xs.append(x); ys.append(y)
        if not xs: return None
        return {"x": min(xs) / self.dsf, "y": min(ys) / self.dsf,
                "w": (max(xs) - min(xs) + 1) / self.dsf, "h": (max(ys) - min(ys) + 1) / self.dsf, "px": len(xs)}


def is_poleish(p):
    r, g, b = p
    return 125 <= r <= 168 and 130 <= g <= 172 and 140 <= b <= 182 and b >= r


def hex2rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def inter(a, b):
    if not a or not b: return None
    w = min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"])
    h = min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"])
    return {"w": r1(w), "h": r1(h), "area": r1(max(0, w) * max(0, h)), "positive": w > 0.05 and h > 0.05}

def gap_v(a, b):
    """a 在 b 上方：返回 a 底到 b 顶的间隙（负=重叠）"""
    if not a or not b: return None
    return r1(b["y"] - (a["y"] + a["h"]))

def dist_rect(a, b):
    dx = max(b["x"] - (a["x"] + a["w"]), a["x"] - (b["x"] + b["w"]), 0)
    dy = max(b["y"] - (a["y"] + a["h"]), a["y"] - (b["y"] + b["h"]), 0)
    return r1(math.hypot(dx, dy))

def build(tag, canvas, frame, image, vw):
    v = View(tag, canvas, frame, image, vw)
    wallish = {(69, 76, 110), (78, 85, 117)}
    # 画布左上角在截图里的真实设备像素位置（canvas 元素可能落在半像素上，Chrome 会吸附）
    xprobe = int(round((canvas["x"] + 60) * v.dsf))
    for y in range(0, v.im.height):
        if v.im.getpixel((min(xprobe, v.im.width - 1), y)) in wallish:
            v.oy = y
            break
    yprobe = int(round((canvas["y"] + 40) * v.dsf))
    for x in range(0, v.im.width):
        if v.im.getpixel((x, min(yprobe, v.im.height - 1))) in wallish:
            v.ox = x
            break
    # 用截图反查地面线（地面第一行可能是砖缝色），校验 frame 与截图同状态
    x = int((canvas["x"] + 5) * v.dsf)
    y0 = int(canvas["y"] * v.dsf)
    found = None
    for y in range(y0, min(v.im.height, y0 + int(canvas["h"] * v.dsf))):
        if v.im.getpixel((x, y)) in v.floor_colors:
            found = y / v.dsf
            break
    v.image_ground = found
    v.expected_ox = canvas["x"] * v.dsf
    v.expected_oy = canvas["y"] * v.dsf
    if found is not None and v.ground is not None and abs(found - v.ground) > 2:
        WARN.append(f"{tag}: frame 地面 {v.ground} 与截图反查 {found} 不一致（状态不同）")
    return v

# ---------------- 构建视图 ----------------
V = {}
V["390"] = build("390", EV["viewports"]["v390"]["ui"]["canvas"], EV["viewports"]["v390"]["frame"], "A11-main-after-boss-390.png", EV["viewports"]["v390"]["ui"]["vw"])
V["390clean"] = build("390clean", SUPP["clean"]["ui"]["canvas"], SUPP["clean"]["frame"], "D01-main-clean-390.png", SUPP["clean"]["ui"]["vw"])
V["375"] = build("375", EV["viewports"]["v375"]["ui"]["canvas"], EV["viewports"]["v375"]["frame"], "B01-main-375.png", EV["viewports"]["v375"]["ui"]["vw"])
V["1280"] = build("1280", EV["viewports"]["v1280"]["ui"]["canvas"], EV["viewports"]["v1280"]["frame"], "C01-main-1280.png", EV["viewports"]["v1280"]["ui"]["vw"])

UI = {
    "390": EV["viewports"]["v390"]["ui"], "390boot": EV["viewports"]["v390-boot"]["ui"],
    "390clean": SUPP["clean"]["ui"],
    "375": EV["viewports"]["v375"]["ui"], "1280": EV["viewports"]["v1280"]["ui"],
    "cards": EV["cards"].get("ui"), "journal": EV["panels"]["journalOpen"]["ui"],
    "arcade": EV["panels"]["arcadeOpen"]["ui"], "team": EV["panels"]["teamOpen"]["ui"],
    "decor": EV["decor"]["uiAfter"], "boss": EV["boss"]["openUi"],
}
for tag, v in V.items():
    OUT["tags"][tag] = {
        "canvas": v.canvas, "scale": v.scale, "u_css": v.u, "ground_css": v.ground,
        "image_ground_css": v.image_ground, "image": v.image_path.split("/")[-1],
        "deviceOffset": {"measured": [v.ox, v.oy], "expected": [v.expected_ox, v.expected_oy]},
        "vw": v.canvas["w"] if v.canvas else None,
    }

# ---------------- 通用几何 ----------------
def geometry(v):
    g = {}
    g["scale"] = v.scale; g["u"] = v.u; g["ground"] = v.ground
    g["desk"] = v.first(c="#8a6a4a")
    g["desk_edge"] = v.first(c="#4a3021", wmin=100, hmax=5)
    g["desk_legs"] = v.find(c="#6d5238")
    g["worker"] = v.sprite("worker-")
    g["pc"] = v.sprite("computer")
    g["cooler"] = v.sprite("watercooler")
    g["fridge"] = v.first(c="#d8e3ea")
    g["plant_pot"] = v.first(c="#a4643f", wmax=0.9 * v.u)
    g["plant_leaf"] = [a for a in v.arcs if a["fill"] == "#4f8f53"]
    g["lamp_shade"] = v.first(c="#ffd76e", w=0.72 * v.u, tol=2)
    if not g["lamp_shade"]:
        g["lamp_shade"] = v.first(c="#ffd76e", wmin=0.5 * v.u, wmax=0.8 * v.u)
    g["lamp_pole"] = v.first(c="#8a8f9c")
    g["window"] = v.first(c="#5fa9d6")
    g["curtains"] = sorted(v.find(c="#9d4e4b"), key=lambda o: o["x"])
    clock_arcs = [a for a in v.arcs if a["fill"] == "#e8e2d0"]
    g["clock"] = max(clock_arcs, key=lambda a: a["lw"] or 0) if clock_arcs else (v.arcs[0] if v.arcs else None)
    g["proj_body"] = v.first(c="#6f7488")
    g["proj_lens"] = v.first(c="#9fe0ff")
    g["board_outer"] = v.first(c="#262b42", wmin=2.2 * v.u, wmax=2.45 * v.u)
    g["board_dark"] = v.first(c="#5f4529")
    g["board_inner"] = v.first(c="#b8a982")
    g["sticky"] = v.first(c="#f3e27a")
    g["aqua"] = v.first(c="#3f6f8a")
    g["chair_body"] = v.first(c="#4a3b52")
    g["rug_outer"] = v.first(c="#8a5f4a")
    g["rug_surface"] = v.first(c="#a97556")
    g["mug"] = v.first(c="#ddd6c6")
    g["mug_coffee"] = v.first(c="#4a3021", wmax=0.2 * v.u)
    g["files"] = v.first(c="#cfd6e6")
    g["files_top"] = v.first(c="#e8eefc")
    g["catbed_outline"] = v.first(c="#262b42", w=1.5 * v.u, hmin=0.7 * v.u, tol=2)
    g["catbed_shadow"] = v.first(c="#262b42", wmin=1.4 * v.u, hmax=0.3 * v.u, amax=0.5)
    g["catbed_base"] = v.first(c="#a4643f", wmin=1.2 * v.u)
    g["catbed_rim"] = v.first(c="#c47a4f")
    g["cat_fur"] = v.find(c="#f0d8b8")
    g["cat_whisker"] = v.find(c="#e2c9a8")
    g["cat_eye"] = v.find(c="#3a3020", wmax=0.1 * v.u, hmax=0.12 * v.u)
    g["cooler_shadow"] = v.first(c="#262b42", wmin=0.6 * v.u, hmax=0.35 * v.u, amax=0.35)
    g["toast_text"] = [t for t in v.texts]
    return g

GEOM = {}
for tag in ["390", "390clean", "375", "1280"]:
    GEOM[tag] = geometry(V[tag])
    for k, val in GEOM[tag].items():
        if isinstance(val, dict) and "x" in val:
            val = {kk: (r1(vv) if isinstance(vv, float) else vv) for kk, vv in val.items()}
    OUT["tags"][tag]["geom"] = {k: (v if not isinstance(v, dict) else ("sprite" if "name" in v else "rect")) for k, v in GEOM[tag].items()}

# ---------------- 修复 1：矮屏台灯罩 × 右窗帘 ----------------
def fix1(v, g):
    shade = g["lamp_shade"]; curs = g["curtains"]
    right = curs[-1] if curs else None; left = curs[0] if curs else None
    win = g["window"]
    res = {"tag": v.tag, "lampShade": shade, "rightCurtain": right, "leftCurtain": left, "window": win,
           "lampXrightCurtain": inter(shade, right), "lampXleftCurtain": inter(shade, left)}
    if shade and right:
        xo = min(shade["x"] + shade["w"], right["x"] + right["w"]) - max(shade["x"], right["x"])
        res["curtainBottom"] = r1(right["y"] + right["h"])
        res["shadeTop"] = r1(shade["y"])
        res["xOverlap_px"] = r1(xo)
        res["verticalGap_px"] = r1(shade["y"] - (right["y"] + right["h"])) if xo > 0.05 else None
        res["contact"] = bool(xo > 0.05 and (shade["y"] - (right["y"] + right["h"])) < 0)
    # 像素：红帘内部是否有灯罩黄像素 / 灯罩矩形内是否有红帘像素
    if shade and right:
        n_red_in_shade, _ = v.mask_count(shade, hex2rgb("#9d4e4b"), tol=6)
        bw = {"x": right["x"], "y": right["y"], "w": right["w"], "h": right["h"]}
        n_yellow_in_cur, _ = v.mask_count(bw, hex2rgb("#ffd76e"), tol=6)
        res["pixel_redInShade"] = n_red_in_shade
        res["pixel_yellowInCurtain"] = n_yellow_in_cur
        # 实际可见灯罩像素（可能被显示器遮挡）
        n_yellow_shade, yellow_px = v.mask_count(shade, hex2rgb("#ffd76e"), tol=6)
        res["visibleShadePx_device"] = n_yellow_shade
        res["expectedShadePx_device"] = int(round(shade["w"] * v.dsf * shade["h"] * v.dsf))
        res["visibleShadeRatio"] = r2(n_yellow_shade / max(1, res["expectedShadePx_device"]))
        if yellow_px:
            xs = [p[0] for p in yellow_px]; ys = [p[1] for p in yellow_px]
            res["visibleShadeBBox_css"] = {"x": r1(min(xs) / v.dsf), "y": r1(min(ys) / v.dsf),
                                           "w": r1((max(xs) - min(xs) + 1) / v.dsf), "h": r1((max(ys) - min(ys) + 1) / v.dsf)}
        # 灯罩可见部分与监视器重合情况
        res["shadeXmonitor"] = inter(shade, g["pc"])
        # 灯杆可见像素（灯罩暖光锥叠加后是 #98999d 一类的混合色）
        if g["lamp_pole"]:
            n_pole, pole_pts = v.mask_pred(g["lamp_pole"], is_poleish)
            res["visiblePolePx_device"] = n_pole
            res["expectedPolePx_device"] = int(round(g["lamp_pole"]["w"] * v.dsf * g["lamp_pole"]["h"] * v.dsf))
            res["visiblePoleRatio"] = r2(n_pole / max(1, res["expectedPolePx_device"]))
            res["poleXpc"] = inter(g["lamp_pole"], g["pc"]) if g["pc"] else None
    return res

# ---------------- 修复 2：FAB 2×2 网格 / 角标 ----------------
def fix2(v, g, ui):
    fab = ui["fabs"]; grid = ui["fabsGrid"]
    cooler = g["cooler"]; rug = g["rug_outer"]
    badges = []
    for f in fab:
        btn = {"x": f["x"], "y": f["y"], "w": f["w"], "h": f["h"]}
        for b in f.get("badges", []):
            br = {"x": b["x"], "y": b["y"], "w": b["w"], "h": b["h"]}
            # 44px 圆形按钮：半径 22，圆心
            cx = f["x"] + f["w"] / 2; cy = f["y"] + f["h"] / 2; r = min(f["w"], f["h"]) / 2
            # 角标矩形四角对圆心的最大超出（近似；圆角胶囊略保守）
            corners = [(br["x"], br["y"]), (br["x"] + br["w"], br["y"]),
                       (br["x"], br["y"] + br["h"]), (br["x"] + br["w"], br["y"] + br["h"])]
            over = max(math.hypot(px - cx, py - cy) - r for px, py in corners)
            badges.append({**b, "fab": f["id"], "bboxProtrusion": r1(max(
                max(0, btn["x"] - br["x"]), max(0, br["x"] + br["w"] - (btn["x"] + btn["w"])),
                max(0, btn["y"] - br["y"]), max(0, br["y"] + br["h"] - (btn["y"] + btn["h"])))),
                "circleOverhang": r1(max(0, over))})
    badge_overlaps = []
    for i in range(len(badges)):
        for j in range(i + 1, len(badges)):
            o = inter(badges[i], badges[j])
            if o and o["positive"]: badge_overlaps.append({"a": badges[i]["cls"], "b": badges[j]["cls"], **o})
    xs = sorted({r1(f["x"]) for f in fab}); ys = sorted({r1(f["y"]) for f in fab})
    return {
        "tag": v.tag, "grid": grid, "buttons": [[f["id"], f["w"], f["h"]] for f in fab],
        "cols": len(xs), "rows": len(ys), "gapsX": [r1(xs[i+1]-xs[i]) for i in range(len(xs)-1)],
        "gapsY": [r1(ys[i+1]-ys[i]) for i in range(len(ys)-1)],
        "badges": badges, "badgeMaxBBoxProtrusion": r1(max([b["bboxProtrusion"] for b in badges] or [0])),
        "badgeMaxCircleOverhang": r1(max([b["circleOverhang"] for b in badges] or [0])),
        "badgeOverlaps": badge_overlaps,
        "gridXcooler": inter(grid, cooler),
        "gridXrug": inter(grid, rug),
        "gridXlamp": inter(grid, g["lamp_shade"]),
        "gridXcatbed": inter(grid, g["catbed_outline"]),
        "gridXfridge": inter(grid, g["fridge"]),
        "gridXplant": inter(grid, g["plant_pot"]),
        "cooler": cooler, "rug": rug,
        "gridBottomToShop": r1(ui["shop"]["y"] - (grid["y"] + grid["h"])),
        "gridRightToApp": r1((ui["app"]["x"] + ui["app"]["w"]) - (grid["x"] + grid["w"])),
        "gridBottomInViewport": r1(ui["vh"] - (grid["y"] + grid["h"])),
    }

def fix2_pixels(v, ui, geom):
    fab = ui["fabs"]; out = {}
    for f in fab:
        for b in f.get("badges", []):
            br = {"x": b["x"], "y": b["y"], "w": b["w"], "h": b["h"]}
            color = {"energy-badge": "#8be28b", "talent-badge": "#ffd76e", "arcade-badge": "#7ec8ff"}.get(b["cls"], "#ffffff")
            c = hex2rgb(color)
            n, pts = v.mask_count(br, c, tol=8)
            cx = f["x"] + f["w"] / 2; cy = f["y"] + f["h"] / 2; r = min(f["w"], f["h"]) / 2
            outside = sum(1 for (x, y) in pts if math.hypot(x / v.dsf - cx, y / v.dsf - cy) > r + 0.01)
            maxd = max([math.hypot(x / v.dsf - cx, y / v.dsf - cy) - r for (x, y) in pts] or [0])
            out[f["id"] + "/" + b["cls"]] = {"badgePx": n, "outsideCirclePx_device": outside,
                                            "maxOutsideCircle_px": r1(max(0, maxd))}
    return out

# ---------------- 修复 3：老板结算可见时长 ----------------
fix3 = {
    "mainRun": {"resultText": EV["boss"].get("resultText"), "picked": EV["boss"].get("pickedLabel"),
                "visibleMs": EV["boss"].get("visibleMs"), "settleMs": EV["boss"].get("settleMs"),
                "resultScreenshotLatencyMs": EV["boss"].get("resultScreenshotLatencyMs")},
    "suppRounds": [{"resultText": b.get("resultText"), "visibleMs": b.get("visibleMs"), "settleMs": b.get("settleMs"),
                    "picked": b.get("picked")} for b in SUPP.get("bossRounds", [])],
}
fix3["allVisibleMs"] = [fix3["mainRun"]["visibleMs"]] + [b["visibleMs"] for b in fix3["suppRounds"] if b["visibleMs"]]
OUT["fixes"]["3_boss_result_ms"] = fix3

# ---------------- 修复 4：公告板便签文字 ----------------
def fix4(v, g):
    sticky = g["sticky"]; outer = g["board_outer"]; board_dark = g["board_dark"]; inner = g["board_inner"]
    t = v.note_text()
    res = {"tag": v.tag, "sticky": sticky, "boardOuter": outer, "boardDark": board_dark, "boardInner": inner,
           "noteTextOp": t and {"text": t["text"], "x": r1(t["x"]), "y": r1(t["y"]), "font": t["font"], "len": len(t["text"].strip())}}
    if not sticky or not outer:
        return res
    # 文字锚点→近似字形框（system-ui 粗体 8px：上沿 ≈ baseline - 0.86*size）
    if t:
        fs = float(t["font"].split("px")[0].split()[-1])
        res["textTopApprox"] = r1(t["y"] - 0.86 * fs)
        res["textTopInsideSticky"] = r1((t["y"] - 0.86 * fs) - sticky["y"])
    # 像素：便签矩形内深色文字 bbox（文字色 #3a3020；排除 #262b42 边框：要求 r>b）
    def is_text(p):
        r, gg, b = p
        return r <= 80 and gg <= 70 and b <= 62 and r > b + 10
    tb = v.bbox_pred(sticky, is_text)
    res["pixelTextBBox"] = tb
    if tb:
        res["pixelTextTopInside"] = r1(tb["y"] - sticky["y"])
        res["pixelTextLeftInside"] = r1(tb["x"] - sticky["x"])
        res["pixelTextRightInside"] = r1((sticky["x"] + sticky["w"]) - (tb["x"] + tb["w"]))
        res["pixelTextBottomInside"] = r1((sticky["y"] + sticky["h"]) - (tb["y"] + tb["h"]))
        res["textDevicePxWidth"] = int(round(tb["w"] * v.dsf))
    # 溢出带：便签上方 4px、右侧 4px（都在板面内）里的文字像素
    band_top = {"x": sticky["x"], "y": sticky["y"] - 4, "w": sticky["w"], "h": 4}
    band_right = {"x": sticky["x"] + sticky["w"], "y": sticky["y"], "w": 4, "h": sticky["h"]}
    res["overflowTopPx"] = (v.bbox_pred(band_top, is_text) or {}).get("px", 0)
    res["overflowRightPx"] = (v.bbox_pred(band_right, is_text) or {}).get("px", 0)
    # 便签右缘 vs 板框
    res["stickyRightVsOuterRight"] = r1((outer["x"] + outer["w"]) - (sticky["x"] + sticky["w"]))
    res["stickyRightVsDarkRight"] = r1((board_dark["x"] + board_dark["w"]) - (sticky["x"] + sticky["w"])) if board_dark else None
    # 便签遮住板右描边的长度（像素）：板右侧描边带 2.9px 内黄色像素
    border = {"x": outer["x"] + outer["w"] - 2.9, "y": sticky["y"], "w": 2.9, "h": sticky["h"]}
    n_y, _ = v.mask_count(border, hex2rgb("#f3e27a"), tol=6)
    res["stickyOverBorderPx_deviceHeight"] = r1(n_y / v.dsf)  # 每列 ≈ dev 行数；下面换算高度
    res["stickyOverBorderPx_device"] = n_y
    if inner:
        res["stickyVsInner"] = inter(sticky, inner)
    return res

# ---------------- 修复 5：投影仪 × 挂钟 ----------------
def fix5(v, g):
    body = g["proj_body"]; lens = g["proj_lens"]; clock = g["clock"]
    res = {"tag": v.tag, "projectorBody": body, "projectorLens": lens, "projPole": v.first(c="#55596b")}
    if clock:
        outer_r = clock["r"] + (clock["lw"] or 0) / 2
        clock_bbox = {"x": r1(clock["cx"] - outer_r), "y": r1(clock["cy"] - outer_r),
                      "w": r1(2 * outer_r), "h": r1(2 * outer_r)}
        res["clockBBoxWithStroke"] = clock_bbox
        res["clockCenter"] = [r1(clock["cx"]), r1(clock["cy"])]
        res["clockR"] = clock["r"]; res["clockLineWidth"] = clock["lw"]
        if body:
            res["gap_bodyBottom_to_clockTop_inclStroke"] = r1(clock_bbox["y"] - (body["y"] + body["h"]))
            res["gap_bodyBottom_to_clockTop_exclStroke"] = r1((clock["cy"] - clock["r"]) - (body["y"] + body["h"]))
        res["bodyXclockBBox"] = inter(body, clock_bbox)
        # 像素：机身灰 bbox 与钟面米色 bbox
        pb = v.bbox_color({"x": body["x"] - 8, "y": body["y"] - 8, "w": body["w"] + 16, "h": body["h"] + 16}, hex2rgb("#6f7488"), tol=2)
        cb = v.bbox_color({"x": clock["cx"] - 40, "y": clock["cy"] - 40, "w": 80, "h": 80}, hex2rgb("#e8e2d0"), tol=2)
        res["pixelProjBBox"] = pb; res["pixelClockFaceBBox"] = cb
        if pb and cb:
            res["pixelGap_px"] = r1(cb["y"] - (pb["y"] + pb["h"]))
        # 沿钟心竖线扫描颜色，直接量"机身底→钟描边顶"的真实像素间隙
        if body and clock:
            xs = int(round(clock["cx"] * v.dsf))
            y0 = int(round((body["y"] + body["h"] - 4) * v.dsf))
            y1 = int(round((clock["cy"] - clock["r"] + 6) * v.dsf))
            rows = []
            for yy in range(y0, y1):
                rows.append((round(yy / v.dsf, 1), v.im.getpixel((min(xs, v.im.width - 1), yy))))
            res["columnScan_atClockCenterX"] = rows
            body_colors = {hex2rgb("#6f7488"), (118, 122, 141)}  # 原色 + 光锥 7% 叠加
            last_body = None; first_dark = None
            for (yy, p) in rows:
                if any(all(abs(p[i] - c[i]) <= 2 for i in range(3)) for c in body_colors):
                    last_body = yy
                if first_dark is None and p == hex2rgb("#262b42"):
                    first_dark = yy
            res["pixelLastBodyRow"] = last_body
            res["pixelFirstClockStrokeRow"] = first_dark
            if last_body is not None and first_dark is not None:
                res["pixelVisualGap_device"] = int(round((first_dark - last_body) * v.dsf))
    return res

# ---------------- 修复 6：猫窝贴地 + 猫耳朵/胡须 + 桌腿 ----------------
def fix6(v, g):
    bed = g["catbed_outline"]; base = g["catbed_base"]; rim = g["catbed_rim"]
    shadow = g["catbed_shadow"]; legs = g["desk_legs"]
    desk_shadow = v.first(c="#262b42", wmin=(54.4 * v.scale) - 0.5 * v.u, hmin=0.3 * v.u, hmax=0.4 * v.u)
    res = {"tag": v.tag, "catbedOutline": bed, "catbedBase": base, "catbedRim": rim, "catbedShadow": shadow,
           "deskLegs": legs, "ground": v.ground,
           "furBlocks": len(g["cat_fur"]), "whiskers": len(g["cat_whisker"]), "catEyes": len(g["cat_eye"])}
    res["furRects"] = [[r1(r["x"]), r1(r["y"]), r1(r["w"]), r1(r["h"])] for r in g["cat_fur"]]
    res["whiskerRects"] = [[r1(r["x"]), r1(r["y"]), r1(r["w"]), r1(r["h"])] for r in g["cat_whisker"]]
    if bed:
        res["bedBottomVsGround"] = r1((bed["y"] + bed["h"]) - v.ground)
        res["bedBottomVsGround_device"] = int(round(((bed["y"] + bed["h"]) - v.ground) * v.dsf))
    if rim:
        res["rimBottomVsGround"] = r1((rim["y"] + rim["h"]) - v.ground)
    if base:
        res["baseBottomVsGround"] = r1((base["y"] + base["h"]) - v.ground)
    if desk_shadow:
        res["deskFloorShadow"] = desk_shadow
        res["deskShadowTopVsGround"] = r1(desk_shadow["y"] - v.ground)
        if bed:
            res["deskShadowTopMinusBedBottom"] = r1(desk_shadow["y"] - (bed["y"] + bed["h"]))
    if shadow and bed:
        res["shadowTopMinusBedBottom"] = r1(shadow["y"] - (bed["y"] + bed["h"]))
        res["shadowTopVsGround"] = r1(shadow["y"] - v.ground)
        res["shadowBottomVsGround"] = r1((shadow["y"] + shadow["h"]) - v.ground)
    if legs and bed:
        ov = []
        for L in legs:
            o = inter(L, bed)
            if o and o["positive"]: ov.append({"leg": [r1(L["x"]), r1(L["y"]), L["w"], L["h"]], **o})
        res["legsXbed"] = ov
        res["legBedGapMin"] = r1(min([dist_rect(L, bed) for L in legs]))
    # 像素：窝底最深可见像素行 vs 地面行；阴影顶行
    if bed:
        roi = {"x": bed["x"] - 2, "y": bed["y"] - 2, "w": bed["w"] + 4, "h": (v.ground - bed["y"]) + 16}
        colors = [hex2rgb("#a4643f"), hex2rgb("#c47a4f"), hex2rgb("#262b42")]
        def is_bed(p):
            return any(all(abs(p[i] - c[i]) <= 2 for i in range(3)) for c in colors)
        bb = v.bbox_pred(roi, is_bed)
        if bb:
            res["pixelBedBottomCss"] = r1(bb["y"] + bb["h"])
            res["pixelBedBottomVsGround"] = r1((bb["y"] + bb["h"]) - v.ground)
        # 阴影：地面色被 #262b42/0.24 叠过后的混合色（#6a584a 基）
        flo = hex2rgb("#6a584a")
        blends = [tuple(int(round(flo[i] * 0.76 + hex2rgb("#262b42")[i] * 0.24)) for i in range(3))]
        roi2 = {"x": bed["x"] - 2, "y": v.ground - 2, "w": bed["w"] + 4, "h": 26}
        def is_shadow(p):
            return any(all(abs(p[i] - c[i]) <= 3 for i in range(3)) for c in blends) and p[0] > 60
        sb = v.bbox_pred(roi2, is_shadow)
        res["pixelShadowBBox"] = sb
        if sb and bb:
            res["pixelShadowGapCss"] = r1((sb["y"]) - (bb["y"] + bb["h"]))
    # 腿色出现在窝矩形内 = 桌腿压窝
    if bed:
        n, _ = v.mask_count(bed, hex2rgb("#6d5238"), tol=4)
        res["pixelLegPxInBedRect"] = n
    # 胡须可见像素
    if g["cat_whisker"]:
        total = 0
        for wr in g["cat_whisker"]:
            n, _ = v.mask_count(wr, hex2rgb("#e2c9a8"), tol=4)
            total += n
        res["pixelWhiskerPx_device"] = total
    if g["cat_fur"]:
        total = 0
        for fr in g["cat_fur"]:
            n, _ = v.mask_count(fr, hex2rgb("#f0d8b8"), tol=4)
            total += n
        res["pixelFurPx_device"] = total
    return res

# ---------------- 修复 7：马克杯 × 键盘 ----------------
def fix7(v, g):
    mug = g["mug"]; pc = g["pc"]; files = g["files"]; worker = g["worker"]; desk = g["desk"]
    res = {"tag": v.tag, "mug": mug, "files": files, "pc": pc, "worker": worker, "desk": desk,
           "mugXpc": inter(mug, pc), "mugXworker": inter(mug, worker), "filesXpc": inter(files, pc),
           "filesXworker": inter(files, worker)}
    if mug and desk:
        res["mugBottomVsDeskTop"] = r1((mug["y"] + mug["h"]) - desk["y"])
    if files and desk:
        res["filesBottomVsDeskTop"] = r1((files["y"] + files["h"]) - desk["y"])
    if mug and pc:
        n, _ = v.mask_count(pc, hex2rgb("#ddd6c6"), tol=6)
        res["pixelMugColorPxInPcRect"] = n
    if mug:
        n, _ = v.mask_count(mug, hex2rgb("#ddd6c6"), tol=6)
        res["mugVisiblePx_device"] = n
        res["mugExpectedPx_device"] = int(round(mug["w"] * v.dsf * mug["h"] * v.dsf))
    return res

# ---------------- 通用：人物/显示器/贴地/互穿/像素整数倍 ----------------
def general(v, g):
    res = {}
    worker = g["worker"]; pc = g["pc"]; desk = g["desk"]; edge = g["desk_edge"]
    res["worker"] = worker; res["pc"] = pc; res["desk"] = desk
    if worker and desk:
        board_bottom = (desk["y"] + desk["h"]) + (edge["h"] if edge else 0)
        res["workerBottom_vs_deskBoardBottom"] = r1((worker["y"] + worker["h"]) - board_bottom)
        res["workerHiddenBehindBoard_px"] = r1(board_bottom - (worker["y"] + worker["h"]))
    res["monitorXworker"] = inter(pc, worker)
    # 精灵整数倍
    sp = []
    for s in v.sprites:
        k = s["w"] / s["sw"] if s["sw"] else None
        sp.append({"name": s["name"], "src": [s["sw"], s["sh"]], "destCss": [s["w"], s["h"]],
                   "kCssPerSrcPx": r2(k), "integer": abs(k - round(k)) < 1e-6,
                   "destDevice": [s["w"] * v.dsf, s["h"] * v.dsf],
                   "destDeviceDiv16": r2((s["w"] * v.dsf) / 16), "posIntegerCss": float(s["x"]).is_integer() and float(s["y"]).is_integer()})
    res["sprites"] = sp
    # 贴地
    ground = v.ground
    res["grounding"] = {
        "coolerBottomVsGround": r1((g["cooler"]["y"] + g["cooler"]["h"]) - ground) if g["cooler"] else None,
        "fridgeBottomVsGround": r1((g["fridge"]["y"] + g["fridge"]["h"]) - ground) if g["fridge"] else None,
        "plantPotBottomVsGround": r1((g["plant_pot"]["y"] + g["plant_pot"]["h"]) - ground) if g["plant_pot"] else None,
        "catbedBottomVsGround": r1((g["catbed_outline"]["y"] + g["catbed_outline"]["h"]) - ground) if g["catbed_outline"] else None,
        "rugTopVsGround": r1(g["rug_outer"]["y"] - ground) if g["rug_outer"] else None,
        "rugBottomVsGround": r1((g["rug_outer"]["y"] + g["rug_outer"]["h"]) - ground) if g["rug_outer"] else None,
        "deskLegBottomVsGround": r1((g["desk_legs"][0]["y"] + g["desk_legs"][0]["h"]) - ground) if g["desk_legs"] else None,
        "workerBottomVsGround": r1((worker["y"] + worker["h"]) - ground) if worker else None,
    }
    # 墙面道具互穿（仅正常高度画出来的）
    props = {"window": g["window"], "leftCurtain": g["curtains"][0] if g["curtains"] else None,
             "rightCurtain": g["curtains"][-1] if len(g["curtains"]) > 1 else None,
             "clock": None, "aquarium": g["aqua"], "board": g["board_outer"], "projector": g["proj_body"]}
    if g["clock"]:
        R = g["clock"]["r"] + (g["clock"]["lw"] or 0) / 2
        props["clock"] = {"x": g["clock"]["cx"] - R, "y": g["clock"]["cy"] - R, "w": 2 * R, "h": 2 * R}
    res["wallProps"] = {k: v for k, v in props.items() if v}
    ov = []
    keys = [k for k, val in props.items() if val]
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            o = inter(props[keys[i]], props[keys[j]])
            if o and o["positive"]:
                ov.append({"a": keys[i], "b": keys[j], **o})
    res["wallOverlaps"] = ov
    # 地面/桌面道具互穿
    props2 = {"desk": desk, "worker": worker, "pc": pc, "cooler": g["cooler"], "fridge": g["fridge"],
              "plant": g["plant_pot"], "catbed": g["catbed_outline"], "lamp": g["lamp_shade"],
              "lampPole": g["lamp_pole"], "mug": g["mug"], "files": g["files"], "rug": g["rug_outer"],
              "chair": g["chair_body"]}
    res["props2"] = {k: v for k, v in props2.items() if v}
    ov2 = []
    keys2 = [k for k, val in props2.items() if val]
    for i in range(len(keys2)):
        for j in range(i + 1, len(keys2)):
            o = inter(props2[keys2[i]], props2[keys2[j]])
            if o and o["positive"]:
                ov2.append({"a": keys2[i], "b": keys2[j], **o})
    res["prop2Overlaps"] = ov2
    # 人物脚是否露出：桌板带内/桌板下方纯黑（精灵描边）像素
    if desk:
        board = {"x": desk["x"], "y": desk["y"], "w": desk["w"], "h": desk["h"] + (edge["h"] if edge else 0)}
        # 只看人物横向范围、且避开显示器（显示器压在桌板上，其黑色描边不算）
        xr = {"x": worker["x"] + 5, "y": board["y"], "w": max(1, (pc["x"] if pc else worker["x"] + worker["w"]) - (worker["x"] + 5)),
              "h": board["h"]}
        n_black_board, _ = v.mask_count(xr, (0, 0, 0), tol=2)
        band = {"x": worker["x"], "y": board["y"] + board["h"] + 1, "w": worker["w"], "h": max(1, ground - board["y"] - board["h"] - 1)}
        n_black_below, _ = v.mask_count(band, (0, 0, 0), tol=2)
        res["pixelBlackInDeskBoard"] = n_black_board
        res["pixelBlackBelowDeskBoard"] = n_black_below
        res["pixelBlackBelowDeskBoardPts"] = (v.mask_count(band, (0, 0, 0), tol=2)[1])[:8]
    # 显示器是否挡脸：把三张打字帧(head/eyes)源像素映射到屏幕，检查是否被显示器覆盖
    if worker and pc:
        src = os.path.join(DIR, "..", "..", "public", "assets", "sprites", worker["name"])
        try:
            sheet = Image.open(src).convert("RGBA")
            row = int(worker["sy"] // 16)
            k = worker["w"] / 16
            eye_pts = []; face_pts = []; white_pts = []
            for col in range(sheet.width // 16):
                for yy in range(3, 11):
                    for xx in range(2, 14):
                        p = sheet.getpixel((col * 16 + xx, row * 16 + yy))
                        if p[3] == 0: continue
                        sx = worker["x"] + xx * k; sy = worker["y"] + yy * k
                        face_pts.append((sx, sy))
                        if p[:3] == (255, 255, 255): eye_pts.append((sx, sy))
            covered_eyes = [q for q in eye_pts if pc["x"] <= q[0] + k / 2 <= pc["x"] + pc["w"] and pc["y"] <= q[1] + k / 2 <= pc["y"] + pc["h"]]
            covered_face = [q for q in face_pts if pc["x"] <= q[0] + k / 2 <= pc["x"] + pc["w"] and pc["y"] <= q[1] + k / 2 <= pc["y"] + pc["h"]]
            # 眼睛白像素在截图里可见数量（按当前帧实际渲染的白色像素统计）
            roi = {"x": worker["x"], "y": worker["y"], "w": worker["w"], "h": min(worker["h"], (g["desk"]["y"] - worker["y"]) if g["desk"] else worker["h"])}
            n_white, white_pts = v.mask_count(roi, (255, 255, 255), tol=0)
            res["faceVsMonitor"] = {
                "workerFrameFromRecorder": {"row": row, "k": k},
                "facePixelsUnion3Frames": len(face_pts),
                "eyeWhitePixelsUnion3Frames": len(eye_pts),
                "eyePixelsCoveredByMonitor": len(covered_eyes),
                "facePixelsCoveredByMonitor": len(covered_face),
                "monitorLeft_x": r1(pc["x"]), "faceRight_x": r1(max(q[0] for q in face_pts) + k),
                "whitePixelsVisibleInWorkerRect": n_white,
            }
        except Exception as e:
            res["faceVsMonitor"] = {"error": str(e)[:120]}
    return res

# ---------------- 像素完整性：精灵整数倍（颜色突变必须落在源像素网格上） ----------------
def align_ratio(v, sprite, xmin=None, xmax=None, ymin=None, ymax=None):
    if not sprite: return None
    kdev = int(round(sprite["w"] / sprite["sw"] * v.dsf))
    x0, y0 = v.dev(sprite["x"], sprite["y"])
    x1, y1 = v.dev(sprite["x"] + sprite["w"], sprite["y"] + sprite["h"])
    xa = max(x0, v.dev(xmin, 0)[0]) if xmin is not None else x0
    xb = min(x1, v.dev(xmax, 0)[0]) if xmax is not None else x1
    ya = max(y0, v.dev(0, ymin)[1]) if ymin is not None else y0
    yb = min(y1, v.dev(0, ymax)[1]) if ymax is not None else y1
    total = 0; aligned = 0
    for y in range(ya, yb):
        prev = v.im.getpixel((xa, y))
        for x in range(xa + 1, xb):
            p = v.im.getpixel((x, y))
            if p != prev:
                total += 1
                if (x - x0) % kdev == 0: aligned += 1
            prev = p
    for x in range(xa, xb):
        prev = v.im.getpixel((x, ya))
        for y in range(ya + 1, yb):
            p = v.im.getpixel((x, y))
            if p != prev:
                total += 1
                if (y - y0) % kdev == 0: aligned += 1
            prev = p
    return {"kDevice": kdev, "transitions": total, "aligned": aligned,
            "alignedRatio": r3(aligned / total) if total else None,
            "region": [r1(xa / v.dsf), r1(ya / v.dsf), r1((xb - xa) / v.dsf), r1((yb - ya) / v.dsf)]}


def always_opaque_uniformity(v, sprite):
    if not sprite: return None
    sheet = Image.open(os.path.join(DIR, "..", "..", "public", "assets", "sprites", sprite["name"])).convert("RGBA")
    row = int(sprite["sy"] // 16)
    cols = sheet.width // 16
    kdev = int(round(sprite["w"] / sprite["sw"] * v.dsf))
    x0, y0 = v.dev(sprite["x"], sprite["y"])
    checked = 0; uniform = 0; bad = []
    for yy in range(16):
        for xx in range(16):
            always = True
            for col in range(cols):
                if sheet.getpixel((col * 16 + xx, row * 16 + yy))[3] == 0: always = False; break
            if not always: continue
            colors = set()
            for dy in range(kdev):
                for dx in range(kdev):
                    px = x0 + xx * kdev + dx; py = y0 + yy * kdev + dy
                    colors.add(v.im.getpixel((px, py)))
            checked += 1
            if len(colors) == 1: uniform += 1
            else: bad.append([xx, yy, len(colors)])
    return {"kDevice": kdev, "alwaysOpaqueBlocks": checked, "uniform": uniform,
            "uniformRatio": r3(uniform / checked) if checked else None, "badSample": bad[:8]}


def sprite_alignment(v, g):
    out = {}
    out["cooler(full)"] = align_ratio(v, g["cooler"])
    out["cooler(alwaysOpaqueBlocks)"] = always_opaque_uniformity(v, g["cooler"])
    out["computer(full)"] = align_ratio(v, g["pc"])
    out["computer(alwaysOpaqueBlocks)"] = always_opaque_uniformity(v, g["pc"])
    if g["worker"] and g["pc"]:
        # 人物：避开被显示器/文件堆后画的区域（只取左侧脸/身体）
        out["worker(clean-left)"] = align_ratio(v, g["worker"], xmin=g["worker"]["x"] + 8,
                                                xmax=min(g["pc"]["x"] - 2, g["worker"]["x"] + g["worker"]["w"] - 2),
                                                ymin=g["worker"]["y"], ymax=g["desk"]["y"] - 2)
    return out

# ---------------- 汇总 ----------------
def r3(x): return round(x, 3)

fixes = {}
fixes["1_lamp_x_curtain"] = {tag: fix1(V[tag], GEOM[tag]) for tag in ["390", "375", "1280"]}
fixes["2_fab_grid"] = {tag: fix2(V[tag], GEOM[tag], UI[k]) for tag, k in [("390", "390"), ("375", "375"), ("1280", "1280")]}
fixes["2_fab_badge_pixels"] = {tag: fix2_pixels(V[tag], UI[k], GEOM[tag]) for tag, k in [("390", "390"), ("375", "375"), ("1280", "1280")]}
fixes["4_board_note"] = {tag: fix4(V[tag], GEOM[tag]) for tag in ["390", "390clean"]}
fixes["5_projector_clock"] = {tag: fix5(V[tag], GEOM[tag]) for tag in ["390", "390clean"]}
fixes["6_catbed"] = {tag: fix6(V[tag], GEOM[tag]) for tag in ["390", "375", "1280"]}
fixes["7_mug"] = {tag: fix7(V[tag], GEOM[tag]) for tag in ["390"]}
general_ = {tag: general(V[tag], GEOM[tag]) for tag in ["390", "375", "1280"]}
pixels = {tag: {"spriteAlignment": sprite_alignment(V[tag], GEOM[tag]), "sprites": V[tag].sprites} for tag in ["390", "375", "1280"]}

# 1280 宽屏空白 / 灯罩悬浮 / FAB 网格压地毯
layout = {}
for tag, ui in [("390", UI["390"]), ("375", UI["375"]), ("1280", UI["1280"])]:
    app = ui["app"]; vp = ui["vw"]
    layout[tag] = {"app": app, "viewportW": vp, "leftBlank": r1(app["x"]), "rightBlank": r1(vp - (app["x"] + app["w"])),
                   "canvas": ui["canvas"], "shop": ui["shop"], "hud": ui["hud"]}
# 灯罩悬浮（矮屏）：可见灯罩/灯杆
for tag in ["375", "1280"]:
    g = GEOM[tag]; shade = g["lamp_shade"]; pole = g["lamp_pole"]; pc = g["pc"]
    if shade and pole:
        n_shade, _ = V[tag].mask_count(shade, hex2rgb("#ffd76e"), tol=6)
        n_pole, _ = V[tag].mask_pred(pole, is_poleish)
        sb = V[tag].bbox_color(shade, hex2rgb("#ffd76e"), tol=6)
        pb2 = V[tag].bbox_pred(pole, is_poleish)
        layout[f"lampShort_{tag}"] = {
            "shade": shade, "pole": pole, "pc": pc,
            "shadeXpc": inter(shade, pc), "poleXpc": inter(pole, pc),
            "shadeVisiblePx": n_shade, "shadeExpectedPx": int(round(shade["w"] * V[tag].dsf * shade["h"] * V[tag].dsf)),
            "shadeVisibleRatio": r2(n_shade / max(1, shade["w"] * V[tag].dsf * shade["h"] * V[tag].dsf)),
            "shadeVisibleBBox": sb,
            "poleVisiblePx": n_pole, "poleExpectedPx": int(round(pole["w"] * V[tag].dsf * pole["h"] * V[tag].dsf)),
            "poleVisibleBBox": pb2,
            "poleHiddenRatio": r2(1 - n_pole / max(1, pole["w"] * V[tag].dsf * pole["h"] * V[tag].dsf)),
        }
# 375 挂钟 × 右窗帘
g = GEOM["375"]
if g["clock"] and len(g["curtains"]) > 1:
    R = g["clock"]["r"] + (g["clock"]["lw"] or 0) / 2
    cb = {"x": g["clock"]["cx"] - R, "y": g["clock"]["cy"] - R, "w": 2 * R, "h": 2 * R}
    rc = g["curtains"][-1]
    n_clock_in_cur, _ = V["375"].mask_count(rc, hex2rgb("#262b42"), tol=4)
    dark_bbox = V["375"].bbox_color(rc, hex2rgb("#262b42"), tol=4)
    layout["375_clock_x_rightCurtain"] = {"clockBBox": cb, "rightCurtain": rc, "overlap": inter(cb, rc),
                                          "darkPxInCurtain": n_clock_in_cur, "darkPxBBoxInCurtain": dark_bbox}

# 商店高度随状态变化（画布抖动）
layout["canvasHeights"] = {
    "390_boot(no upgrade)": {"canvas": UI["390boot"]["canvas"]["h"], "shop": UI["390boot"]["shop"]["h"], "hud": UI["390boot"]["hud"]["h"], "cardH": UI["390boot"]["shopCards"][0]["h"]},
    "390_after3upgrades": {"canvas": UI["390"]["canvas"]["h"], "shop": UI["390"]["shop"]["h"], "hud": UI["390"]["hud"]["h"], "cardH": UI["390"]["shopCards"][0]["h"]},
    "390clean(granted,no upgrade)": {"canvas": UI["390clean"]["canvas"]["h"], "shop": UI["390clean"]["shop"]["h"], "hud": UI["390clean"]["hud"]["h"], "cardH": UI["390clean"]["shopCards"][0]["h"]},
    "375": {"canvas": UI["375"]["canvas"]["h"], "shop": UI["375"]["shop"]["h"], "hud": UI["375"]["hud"]["h"], "cardH": UI["375"]["shopCards"][0]["h"]},
    "1280": {"canvas": UI["1280"]["canvas"]["h"], "shop": UI["1280"]["shop"]["h"], "hud": UI["1280"]["hud"]["h"], "cardH": UI["1280"]["shopCards"][0]["h"]},
}

# 按钮尺寸审计
btn_audit = {}
for name, ui in [("scene390", UI["390"]), ("cards", UI["cards"]), ("journal", UI["journal"]),
                 ("arcade", UI["arcade"]), ("team", UI["team"]), ("decor", UI["decor"]), ("boss", UI["boss"])]:
    items = []
    if ui:
        for b in (ui.get("panelButtons") or []):
            items.append({"id": b.get("id") or b.get("cls"), "text": b.get("text"), "w": r1(b["w"]), "h": r1(b["h"]), "disabled": b.get("disabled")})
        for b in (ui.get("bossOpts") or []):
            items.append({"id": "boss-opt:" + b.get("choice", ""), "text": b.get("text"), "w": r1(b["w"]), "h": r1(b["h"])})
    btn_audit[name] = items
btn_audit["fab"] = [{"id": f["id"], "w": f["w"], "h": f["h"]} for f in UI["390"]["fabs"]]
btn_audit["shopCards"] = [{"id": c["id"], "w": r1(c["w"]), "h": r1(c["h"])} for c in UI["390"]["shopCards"][:3]]

# 手感
feel = {
    "clickLatency_390": EV["taps"]["latency"],
    "clickLatency_375": EV["latency"]["v375"],
    "tapDispatchAvgMs": EV["taps"]["dispatchAvgMs"],
    "floatText": EV["floatText"],
    "panelTimings": {k: {"openMs": (v.get("openMs") if isinstance(v, dict) else None),
                         "closeMs": (v.get("closeMs") if isinstance(v, dict) else None),
                         "wallOpenMs": (v.get("wallOpenMs") if isinstance(v, dict) else None)}
                     for k, v in EV["panels"].items()},
    "cardsCloseMs": (EV["cards"].get("closeMs") or {}).get("sinceDown") if EV["cards"].get("closeMs") else None,
    "bossResultMs": fix3["allVisibleMs"],
    "bossSettleMs": fix3["mainRun"]["settleMs"],
    "screenshotClean": {"sceneShots": len([s for s in EV["shots"] if s["type"] == "scene"]),
                        "panelShots": len([s for s in EV["shots"] if s["type"] == "panel"]),
                        "instantShots": len([s for s in EV["shots"] if s["type"] == "instant-scene"]),
                        "allModalsHiddenBefore": all(not any(s.get("modals", {}).values()) for s in EV["shots"] if s["type"] in ("scene", "instant-scene"))},
}

def ser(o):
    if isinstance(o, dict):
        return {k: (r1(v) if isinstance(v, (int, float)) else ser(v)) for k, v in o.items()}
    if isinstance(o, list):
        return [ser(x) for x in o]
    return o


OUT["geom"] = {tag: ser(GEOM[tag]) for tag in ["390", "390clean", "375", "1280"]}
OUT["fixes"] = fixes
OUT["general"] = general_
OUT["pixels"] = pixels
OUT["layout"] = layout
OUT["buttons"] = btn_audit
OUT["feel"] = feel
OUT["warnings"] = WARN

with open(os.path.join(DIR, "metrics.json"), "w") as f:
    json.dump(OUT, f, ensure_ascii=False, indent=1)

# 控制台摘要
def pr(k, v): print(f"{k}: {json.dumps(v, ensure_ascii=False)}")
print("=== 修复1 台灯×窗帘 ===")
for tag, x in fixes["1_lamp_x_curtain"].items():
    pr(tag, {k: x.get(k) for k in ["verticalGap_px", "xOverlap_px", "lampXrightCurtain", "pixel_redInShade", "pixel_yellowInCurtain", "visibleShadeRatio", "visiblePolePx_device", "shadeXmonitor"]})
print("=== 修复2 FAB ===")
for tag, x in fixes["2_fab_grid"].items():
    pr(tag, {k: x.get(k) for k in ["grid", "cols", "rows", "buttons", "badgeMaxBBoxProtrusion", "badgeMaxCircleOverhang", "badgeOverlaps", "gridXcooler", "gridXrug", "gridBottomToShop"]})
pr("badgePixels390", fixes["2_fab_badge_pixels"]["390"])
pr("badgePixels375", fixes["2_fab_badge_pixels"]["375"])
print("=== 修复3 老板 ===")
pr("boss", fix3)
print("=== 修复4 便签 ===")
for tag, x in fixes["4_board_note"].items():
    pr(tag, {k: x.get(k) for k in ["sticky", "textTopInsideSticky", "pixelTextBBox", "pixelTextTopInside", "pixelTextRightInside", "overflowTopPx", "overflowRightPx", "stickyRightVsOuterRight", "stickyRightVsDarkRight", "stickyOverBorderPx_device", "noteTextOp"]})
print("=== 修复5 投影仪×挂钟 ===")
for tag, x in fixes["5_projector_clock"].items():
    pr(tag, {k: x.get(k) for k in ["projectorBody", "clockBBoxWithStroke", "gap_bodyBottom_to_clockTop_inclStroke", "gap_bodyBottom_to_clockTop_exclStroke", "pixelGap_px", "bodyXclockBBox"]})
print("=== 修复6 猫窝 ===")
for tag, x in fixes["6_catbed"].items():
    pr(tag, {k: x.get(k) for k in ["catbedOutline", "bedBottomVsGround", "bedBottomVsGround_device", "shadowTopMinusBedBottom", "shadowTopVsGround", "legsXbed", "legBedGapMin", "pixelBedBottomVsGround", "pixelShadowBBox", "pixelShadowGapCss", "pixelLegPxInBedRect", "furBlocks", "whiskers", "pixelWhiskerPx_device", "furRects"]})
print("=== 修复7 马克杯 ===")
pr("390", {k: v for k, v in fixes["7_mug"]["390"].items() if k not in ("mug", "pc", "worker", "desk", "files")})
print("=== 通用 ===")
for tag, x in general_.items():
    pr(tag, {k: x.get(k) for k in ["workerBottom_vs_deskBoardBottom", "workerHiddenBehindBoard_px", "monitorXworker", "grounding", "wallOverlaps", "prop2Overlaps", "pixelBlackInDeskBoard", "pixelBlackBelowDeskBoard", "workerFrame", "sprites"]})
print("=== 精灵块一致性 ===")
pr("uniform", pixels)
print("=== 布局副作用 ===")
pr("layout", layout)
print("=== 按钮 ===")
pr("buttons", btn_audit)
print("=== 手感 ===")
pr("feel", feel)
if WARN: print("WARN:", WARN)
print("saved metrics.json")