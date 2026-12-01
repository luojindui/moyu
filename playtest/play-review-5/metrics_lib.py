#!/usr/bin/env python3
# 第四轮验收（v1.0.8）量测工具库：从真实渲染帧的 draw-call 记录 + 真实截图 PNG 计算几何/像素。
# （View/build/像素工具从第三轮 analyze.py 复用，DIR 指向 play-review-4）
# 坐标：frames 里记录的矩形/文字/圆弧参数 = 画布内 CSS px；页面 CSS = canvas.x/y + 参数；设备像素 = CSS * dsf(2)
import json, os, math
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))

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


def r3(x): return round(x, 3)
