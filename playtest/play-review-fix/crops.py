#!/usr/bin/env python3
# v1.0.7 复验放大裁切（NEAREST 4–8×）+ 修复前/后并排对照图
import json, os
from PIL import Image

DIR = os.path.dirname(os.path.abspath(__file__))
EV = json.load(open(os.path.join(DIR, "evidence.json")))
M = json.load(open(os.path.join(DIR, "metrics-fix.json")))
OUT = []


def union(rects, pad=14):
    rs = [r for r in rects if r]
    if not rs:
        return None
    x0 = min(r["x"] for r in rs) - pad
    y0 = min(r["y"] for r in rs) - pad
    x1 = max(r["x"] + r["w"] for r in rs) + pad
    y1 = max(r["y"] + r["h"] for r in rs) + pad
    return {"x": max(0, x0), "y": max(0, y0), "w": x1 - max(0, x0), "h": y1 - max(0, y0)}


def crop(src, rect, dsf, zoom, out, max_w=1400):
    im = Image.open(os.path.join(DIR, src)).convert("RGB")
    if not rect:
        print("  [skip]", out, "no rect")
        return None
    x, y = round(rect["x"] * dsf), round(rect["y"] * dsf)
    w, h = max(2, round(rect["w"] * dsf)), max(2, round(rect["h"] * dsf))
    x, y = max(0, min(x, im.width - 2)), max(0, min(y, im.height - 2))
    w, h = min(w, im.width - x), min(h, im.height - y)
    c = im.crop((x, y, x + w, y + h))
    f = max(1, int(round(zoom / dsf)))
    while c.width * f > max_w and f > 1:
        f -= 1
    o = c.resize((c.width * f, c.height * f), Image.NEAREST)
    o.save(os.path.join(DIR, out))
    OUT.append(out)
    print(f"  {out} {o.width}x{o.height} net {dsf*f}x CSS")
    return o


def compare(before, after, out, height=520):
    a = Image.open(os.path.join(DIR, "before", before)).convert("RGB")
    b = Image.open(os.path.join(DIR, after)).convert("RGB")
    def fit(im):
        r = height / im.height
        return im.resize((max(2, round(im.width * r)), height), Image.NEAREST)
    a, b = fit(a), fit(b)
    gap = 24
    canvas = Image.new("RGB", (a.width + gap + b.width, height), (18, 18, 26))
    canvas.paste(a, (0, 0))
    canvas.paste(b, (a.width + gap, 0))
    canvas.save(os.path.join(DIR, out))
    OUT.append(out)
    print(f"  {out} {canvas.width}x{canvas.height} (左=修复前 v1.0.6 / 右=修复后 v1.0.7)")


# ---------- 1) FAB 2×2 + 饮水机 ----------
for tag, shot in [("v390", "A01-fix-390-decorated.png"), ("v375", "B01-fix-375.png"), ("v1280", "C01-fix-1280.png")]:
    f = M["fab"][tag]
    crop(shot, union([f["grid"], f["cooler"]], 16), 2, 5, f"z-fix-{tag}-fabs-cooler.png")

# ---------- 2) 375 台灯 × 右窗帘 ----------
l = M["lamp"]["v375"]
crop("B01-fix-375.png", union([l["lampShade"], l["rightCurtain"], l["windowGlass"]], 16), 2, 6, "z-fix-375-lamp-curtain.png")
l2 = M["lamp"]["v1280"]
crop("C01-fix-1280.png", union([l2["lampShade"], l2["rightCurtain"], l2["windowGlass"]], 16), 2, 5, "z-fix-1280-lamp-curtain.png")
l0 = M["lamp"]["v390"]
crop("A01-fix-390-decorated.png", union([l0["lampShade"], l0["windowGlass"]], 16), 2, 5, "z-fix-390-lamp.png")

# ---------- 3) 老板结果面板 ----------
boss = EV["boss"]
crop("A03-fix-boss-result.png", {"x": boss["box"]["x"] - 6, "y": boss["box"]["y"] - 6, "w": boss["box"]["w"] + 12, "h": boss["box"]["h"] + 12}, 2, 3, "z-fix-boss-result.png")

# ---------- 4) 便签文字 ----------
n = M["note"]
crop("D01-fix-390-dsf1.png", union([n["boardOutline"], n["sticky"]], 8), 1, 8, "z-fix-390-board-note.png")

# ---------- 5) 投影仪 × 挂钟 ----------
p = M["projector"]
crop("A01-fix-390-decorated.png", union([p["projectorBody"], p["clockArc"]], 12), 2, 6, "z-fix-390-projector-clock.png")

# ---------- 6) 猫窝 + 猫 ----------
c = M["catbed"]
crop("A01-fix-390-decorated.png", union([c["bedOutline"]] + c["legs"], 14), 2, 8, "z-fix-390-catbed.png")

# ---------- 7) 马克杯 ----------
m = M["mug"]
crop("A01-fix-390-decorated.png", union([m["mug"], m["pc"]], 12), 2, 7, "z-fix-390-mug-keyboard.png")

# ---------- 修复前/后并排 ----------
compare("z13-390-fabs-badges.png", "z-fix-v390-fabs-cooler.png", "compare-390-fabs.png")
compare("z5-375-cooler-fabs.png", "z-fix-v375-fabs-cooler.png", "compare-375-fabs.png")
compare("z6-1280-cooler-fabs.png", "z-fix-v1280-fabs-cooler.png", "compare-1280-fabs.png")
compare("z1-375-lamp-window.png", "z-fix-375-lamp-curtain.png", "compare-375-lamp-curtain.png")
compare("z3-390-board-note.png", "z-fix-390-board-note.png", "compare-390-board-note.png")
compare("z10-390-catbed.png", "z-fix-390-catbed.png", "compare-390-catbed.png")
compare("z12-390-mug-keyboard.png", "z-fix-390-mug-keyboard.png", "compare-390-mug.png")
compare("z4-390-wall-clock-projector.png", "z-fix-390-projector-clock.png", "compare-390-projector-clock.png")
compare("z2-boss-result.png", "z-fix-boss-result.png", "compare-boss-result.png")

json.dump(OUT, open(os.path.join(DIR, "crops-fix.json"), "w"), ensure_ascii=False, indent=1)
print(f"\n共 {len(OUT)} 张")