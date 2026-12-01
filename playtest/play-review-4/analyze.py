#!/usr/bin/env python3
# 第四轮验收（v1.0.8）量测：真实渲染帧 draw-call + 真实截图 PNG。
# 坐标：frame 内记录 = 画布内 CSS px；页面 CSS = canvas.x/y + 参数；设备像素 = CSS * dsf(2)
import json, os, math
from PIL import Image
import metrics_lib as ML
from metrics_lib import r1, r2, r3, hex2rgb, inter, gap_v, dist_rect, is_poleish, View, build, WARN

DIR = os.path.dirname(os.path.abspath(__file__))
EV = json.load(open(os.path.join(DIR, "evidence.json")))
SUPP = json.load(open(os.path.join(DIR, "supp.json"))) if os.path.exists(os.path.join(DIR, "supp.json")) else {}
OUT = {"tags": {}, "firstBuy": {}, "questOverlay": {}, "fix1_lamp": {}, "fix3_clock": {},
       "p3": {}, "general": {}, "layout": {}, "feel": {}, "notes": []}
WARN.clear()

# ---------------- 视图 ----------------
def mk(tag, canvas, frame, image, vw, force=False):
    v = build(tag, canvas, frame, image, vw)
    if force or abs((v.oy or 0) - canvas["y"] * v.dsf) > 2.5 or abs((v.ox or 0) - canvas["x"] * v.dsf) > 2.5:
        v.ox = canvas["x"] * v.dsf
        v.oy = canvas["y"] * v.dsf
        v.forcedOrigin = True
    else:
        v.forcedOrigin = False
    return v

V = {}
def addv(key, tagv, canvas, frame, image):
    V[key] = mk(tagv, canvas, frame, image, tagv["vw"] if "vw" in tagv else None)
def addv2(key, tagv, canvas, frame, image, vw, force=False):
    V[key] = mk(key, canvas, frame, image, vw, force)

addv2("390boot", EV["viewports"]["v390-boot"], EV["viewports"]["v390-boot"]["ui"]["canvas"], EV["viewports"]["v390-boot"]["frame"], "A00-main-boot-390.png", EV["viewports"]["v390-boot"]["ui"]["vw"], True)
addv2("390pre", EV["firstBuy"]["before"], EV["firstBuy"]["before"]["ui"]["canvas"] if False else EV["viewports"]["v390"]["ui"]["canvas"], None, None, None) if False else None
# 首购前/后：canvas 尺寸取自 evidence.firstBuy，截图 A03/A04
addv2("390pre", {}, EV["firstBuy"]["before"]["probe"]["canvas"], EV["firstBuy"]["before"]["frame"], "A03-first-buy-before-390.png", 390, True)
addv2("390post", {}, EV["firstBuy"]["after"]["probe"]["canvas"], EV["firstBuy"]["after"]["frame"], "A04-first-buy-after-390.png", 390, True)
addv2("390", {}, EV["viewports"]["v390"]["ui"]["canvas"], EV["viewports"]["v390"]["frame"], "A11-main-decorated-390.png", EV["viewports"]["v390"]["ui"]["vw"])
addv2("390boss", {}, EV["viewports"]["v390-after-boss"]["ui"]["canvas"], EV["viewports"]["v390-after-boss"]["frame"], "A16-main-after-boss-390.png", EV["viewports"]["v390-after-boss"]["ui"]["vw"])
addv2("375", {}, EV["viewports"]["v375"]["ui"]["canvas"], EV["viewports"]["v375"]["frame"], "B01-main-375.png", EV["viewports"]["v375"]["ui"]["vw"])
addv2("1280", {}, EV["viewports"]["v1280"]["ui"]["canvas"], EV["viewports"]["v1280"]["frame"], "C01-main-1280.png", EV["viewports"]["v1280"]["ui"]["vw"])
if os.path.exists(os.path.join(DIR, "B00-quest-overlay-375.png")):
    addv2("375quest", {}, SUPP["questBand375"]["canvas"], SUPP.get("frameQuest375") or [], "B00-quest-overlay-375.png", 375, True)
if os.path.exists(os.path.join(DIR, "C00-quest-overlay-1280.png")):
    addv2("1280quest", {}, SUPP["questBand1280"]["canvas"], SUPP.get("frameQuest1280") or [], "C00-quest-overlay-1280.png", 1280, True)

for k, v in V.items():
    OUT["tags"][k] = {"canvas": v.canvas, "scale": v.scale, "u_css": v.u, "ground": v.ground,
                      "imageGround": v.image_ground, "deviceOffset": {"measured": [v.ox, v.oy],
                      "expected": [v.canvas["x"] * v.dsf, v.canvas["y"] * v.dsf]},
                      "forcedOrigin": getattr(v, "forcedOrigin", False), "image": v.image_path.split("/")[-1]}

# ---------------- 几何 ----------------
def geom(v):
    g = {}
    g["scale"], g["u"], g["ground"] = v.scale, v.u, v.ground
    g["desk"] = v.first(c="#8a6a4a")
    g["desk_edge"] = v.first(c="#4a3021", wmin=(100 * (v.scale / 3.0)) if v.scale else 60, hmax=6)
    g["desk_legs"] = v.find(c="#6d5238")
    g["worker"] = v.sprite("worker-")
    g["pc"] = v.sprite("computer")
    g["cooler"] = v.sprite("watercooler")
    g["fridge"] = v.first(c="#d8e3ea")
    g["plant_pot"] = v.first(c="#a4643f", wmax=0.95 * v.u)
    g["plant_leaf"] = [a for a in v.arcs if a["fill"] == "#4f8f53"]
    # 台灯：灯罩 #ffd76e（0.72u 宽），灯杆 #8a8f9c（0.18u 宽）
    g["lamp_shade"] = v.first(c="#ffd76e", wmin=0.6 * v.u, wmax=0.85 * v.u, hmax=0.5 * v.u)
    g["lamp_pole"] = v.first(c="#8a8f9c", wmax=0.3 * v.u)
    g["window"] = v.first(c="#5fa9d6")
    g["window_top"] = v.first(c="#8ec4e8")
    g["curtains"] = sorted(v.find(c="#9d4e4b"), key=lambda o: o["x"])
    clock_arcs = [a for a in v.arcs if a["fill"] == "#e8e2d0"]
    g["clock"] = max(clock_arcs, key=lambda a: a["lw"] or 0) if clock_arcs else None
    g["proj_body"] = v.first(c="#6f7488")
    g["proj_lens"] = v.first(c="#9fe0ff")
    g["proj_pole"] = v.first(c="#55596b")
    g["board_outer"] = v.first(c="#262b42", wmin=2.2 * v.u, wmax=2.45 * v.u)
    g["board_dark"] = v.first(c="#5f4529")
    g["board_inner"] = v.first(c="#b8a982")
    g["sticky"] = v.first(c="#f3e27a", wmax=0.85 * v.u)
    g["aqua"] = v.first(c="#3f6f8a")
    g["chair_body"] = v.first(c="#4a3b52")
    g["rug_outer"] = v.first(c="#8a5f4a")
    g["rug_surface"] = v.first(c="#a97556")
    g["mug"] = v.first(c="#ddd6c6", wmax=0.4 * v.u)
    g["files"] = v.first(c="#cfd6e6")
    g["catbed_outline"] = v.first(c="#262b42", wmin=1.3 * v.u, hmin=0.6 * v.u, hmax=1.1 * v.u, wmax=1.7 * v.u)
    g["catbed_shadow"] = v.first(c="#262b42", wmin=1.3 * v.u, wmax=1.7 * v.u, hmax=0.32 * v.u, amax=0.5)
    g["catbed_base"] = v.first(c="#a4643f", wmin=1.1 * v.u)
    g["catbed_rim"] = v.first(c="#c47a4f")
    g["cat_fur"] = v.find(c="#f0d8b8")
    g["cat_whisker"] = v.find(c="#e2c9a8")
    g["cat_eye"] = v.find(c="#3a3020", wmax=0.12 * v.u, hmax=0.14 * v.u)
    g["chandelier_shade"] = v.first(c="#4b5271")
    g["chandelier_cord"] = v.first(c="#262b42", wmax=0.2 * v.u, hmin=0.8 * v.u)
    return g

G = {k: (geom(v) if v.rects or v.sprites else {}) for k, v in V.items()}

def ser(o):
    if isinstance(o, dict):
        return {k: (r2(vv) if isinstance(vv, float) else ser(vv)) for k, vv in o.items()}
    if isinstance(o, list):
        return [ser(x) for x in o]
    if isinstance(o, float):
        return r2(o)
    return o
OUT["geom"] = {k: ser(g) for k, g in G.items()}
for k, g in G.items():
    OUT["tags"][k]["geom"] = {kk: (("sprite:" + str(vv.get("name"))) if isinstance(vv, dict) and "name" in vv
                             else ("rect" if isinstance(vv, dict) else (str(vv) if not isinstance(vv, list) else "list")))
                             for kk, vv in g.items()}

# ---------------- 首购跳变 ----------------
def scene_landmarks(v, g):
    d = {}
    def add(name, rect):
        if rect: d[name] = {"x": r1(rect["x"]), "y": r1(rect["y"]), "w": r1(rect["w"]), "h": r1(rect["h"])}
    add("ground", {"x": v.canvas["x"], "y": v.ground, "w": 0, "h": 0} if v.ground else None)
    add("desk", g["desk"]); add("worker", g["worker"]); add("pc", g["pc"])
    add("window", g["window"]); add("clock", {"x": g["clock"]["cx"] - g["clock"]["r"], "y": g["clock"]["cy"] - g["clock"]["r"],
        "w": 2 * g["clock"]["r"], "h": 2 * g["clock"]["r"]} if g["clock"] else None)
    add("chandelier_shade", g["chandelier_shade"]); add("chandelier_cord", g["chandelier_cord"])
    add("cooler", g["cooler"]); add("board", g["board_outer"])
    return d

lm_pre = scene_landmarks(V["390pre"], G["390pre"])
lm_post = scene_landmarks(V["390post"], G["390post"])
lm_boot = scene_landmarks(V["390boot"], G["390boot"])
def ground_from_image(v):
    im, dsf = v.im, v.dsf
    x = int(round((v.canvas["x"] + 4.5) * dsf))
    y0 = int(round(v.canvas["y"] * dsf)); y1 = int(round((v.canvas["y"] + v.canvas["h"]) * dsf))
    for y in range(y0, min(im.height, y1)):
        if im.getpixel((x, y)) in v.floor_colors:
            return round(y / dsf, 2)
    return None
fb = {
    "canvasBefore": EV["firstBuy"]["before"]["probe"]["canvas"], "canvasAfter": EV["firstBuy"]["after"]["probe"]["canvas"],
    "hudBefore": EV["firstBuy"]["before"]["probe"]["hud"], "hudAfter": EV["firstBuy"]["after"]["probe"]["hud"],
    "shopBefore": EV["firstBuy"]["before"]["probe"]["shop"], "shopAfter": EV["firstBuy"]["after"]["probe"]["shop"],
    "fabsBefore": EV["firstBuy"]["before"]["probe"]["fabs"], "fabsAfter": EV["firstBuy"]["after"]["probe"]["fabs"],
    "questBefore": EV["firstBuy"]["before"]["probe"]["quest"], "questAfter": EV["firstBuy"]["after"]["probe"]["quest"],
    "cardHBefore": [c["h"] for c in EV["firstBuy"]["before"]["probe"]["cards"]],
    "cardHAfter": [c["h"] for c in EV["firstBuy"]["after"]["probe"]["cards"]],
    "coffeeNextBefore": [c["next"] for c in EV["firstBuy"]["before"]["probe"]["cards"] if c["id"] == "coffee"],
    "coffeeNextAfter": [c["next"] for c in EV["firstBuy"]["after"]["probe"]["cards"] if c["id"] == "coffee"],
    "shopLevelCss": EV["firstBuy"]["after"]["probe"]["shopLevelCss"],
    "jumpFrames": EV["firstBuy"]["jump"]["jumpFrames"], "worstJump": EV["firstBuy"]["jump"]["worstFrameJump"],
    "frames": EV["firstBuy"]["jump"]["frames"],
    "landmarksBefore": lm_pre, "landmarksAfter": lm_post, "landmarksBoot": lm_boot,
    "groundFrameBefore": V["390pre"].ground, "groundFrameAfter": V["390post"].ground,
    "groundImageBefore": ground_from_image(V["390pre"]), "groundImageAfter": ground_from_image(V["390post"]),
    "groundImageBoot": ground_from_image(V["390boot"]),
    "childProbe": SUPP.get("childProbe", {}),
    "jump375": SUPP.get("jump375", {}), "jump1280": SUPP.get("jump1280", {}),
}
deltas = {}
for k in ["groundFrame", "desk", "worker", "pc", "window", "chandelier_shade", "chandelier_cord", "cooler", "board", "clock"]:
    a = lm_pre.get(k) or ({"y": fb["groundFrameBefore"]} if k == "groundFrame" else None)
    b = lm_post.get(k) or ({"y": fb["groundFrameAfter"]} if k == "groundFrame" else None)
    if a and b: deltas[k] = round(b["y"] - a["y"], 2)
fb["landmarkDeltaY"] = deltas
fb["canvasDeltaH"] = round(fb["canvasAfter"]["h"] - fb["canvasBefore"]["h"], 2)
fb["shopDeltaH"] = round(fb["shopAfter"]["h"] - fb["shopBefore"]["h"], 2)
fb["fabsDeltaY"] = round(fb["fabsAfter"]["y"] - fb["fabsBefore"]["y"], 2)
fb["hudDeltaH"] = round(fb["hudAfter"]["h"] - fb["hudBefore"]["h"], 2)
fb["groundDeltaFrame"] = round((fb["groundFrameAfter"] or 0) - (fb["groundFrameBefore"] or 0), 2)
fb["groundDeltaImage"] = round((fb["groundImageAfter"] or 0) - (fb["groundImageBefore"] or 0), 2)
fb["sceneShiftPctOfCanvasH"] = r1(100 * abs(fb["groundDeltaFrame"]) / fb["canvasBefore"]["h"])
OUT["firstBuy"] = fb

# ---------------- 修复 2：台灯 ----------------
def lamp_analysis(v, g):
    res = {"tag": v.tag}
    shade, pole, pc, worker, desk = g["lamp_shade"], g["lamp_pole"], g["pc"], g["worker"], g["desk"]
    res.update({"shade": shade, "pole": pole, "pc": pc, "worker": worker, "desk": desk})
    if shade and pole:
        res["shadeCenterX"] = r1(shade["x"] + shade["w"] / 2)
        res["poleBottom"] = r1(pole["y"] + pole["h"])
        res["shadeXpc"] = inter(shade, pc); res["poleXpc"] = inter(pole, pc)
        res["shadeXworker"] = inter(shade, worker); res["poleXworker"] = inter(pole, worker)
        res["shadeXchair"] = inter(shade, g["chair_body"]); res["poleXchair"] = inter(pole, g["chair_body"])
        res["shadeXdesk"] = inter(shade, desk)
        if desk: res["poleBottomVsDeskTop"] = r1((pole["y"] + pole["h"]) - desk["y"])
        if worker: res["shadeVsWorkerCenterX"] = r1(shade["x"] - worker["x"])
        # 像素：灯杆可见率
        n_pole, _ = v.mask_pred(pole, is_poleish, pad=0)
        exp = max(1, int(round(pole["w"] * v.dsf)) * int(round(pole["h"] * v.dsf)))
        res["poleVisiblePx"] = n_pole; res["poleExpectedPx"] = exp
        res["poleVisibleRatio"] = r2(n_pole / exp)
        pb = v.bbox_pred(pole, is_poleish)
        res["poleVisibleBBox"] = pb
        # 灯罩可见率
        n_shade, shade_pts = v.mask_count(shade, hex2rgb("#ffd76e"), tol=6)
        exp_s = max(1, int(round(shade["w"] * v.dsf)) * int(round(shade["h"] * v.dsf)))
        res["shadeVisiblePx"] = n_shade; res["shadeExpectedPx"] = exp_s
        res["shadeVisibleRatio"] = r2(n_shade / exp_s)
        # 灯罩是否压窗/帘/挂钟（几何）
        for name in ["window", "chandelier_shade", "clock_bbox"]:
            if name == "clock_bbox" and g["clock"]:
                R = g["clock"]["r"] + (g["clock"]["lw"] or 0) / 2
                cb = {"x": g["clock"]["cx"] - R, "y": g["clock"]["cy"] - R, "w": 2 * R, "h": 2 * R}
                res["shadeX" + name] = inter(shade, cb)
            elif name in g and g[name]:
                res["shadeX" + name] = inter(shade, g[name])
        if g["curtains"]:
            res["shadeXcurtains"] = [inter(shade, c) for c in g["curtains"]]
            res["poleXcurtains"] = [inter(pole, c) for c in g["curtains"]]
        # 灯杆被后续绘制对象遮挡的几何比例
        cov = 0.0
        for obj, nm in ((pc, "pc"), (worker, "worker"), (g["chair_body"], "chair"), (desk, "desk")):
            if not obj: continue
            o = inter(pole, obj)
            if o and o["positive"]:
                res["poleHiddenBy_" + nm] = o
                cov += o["area"]
        res["poleGeomHiddenRatio"] = r2(min(1.0, cov / max(1e-6, pole["w"] * pole["h"])))
        res["poleOccluders"] = {nm: obj for nm, obj in (("mug", g["mug"]), ("files", g["files"])) if obj}
        res["poleVisiblePct"] = r2(100 * n_pole / exp)
    return res

OUT["fix1_lamp"] = {k: lamp_analysis(V[k], G[k]) for k in ["390", "375", "1280"]}

# ---------------- 修复 3：挂钟 × 右窗帘 ----------------
def clock_analysis(v, g):
    res = {"tag": v.tag}
    if not g["clock"]:
        res["error"] = "no clock arc"
        return res
    clk = g["clock"]
    R = clk["r"] + (clk["lw"] or 0) / 2
    cb = {"x": r1(clk["cx"] - R), "y": r1(clk["cy"] - R), "w": r1(2 * R), "h": r1(2 * R)}
    res.update({"clockBBoxWithStroke": cb, "clockCenter": [r1(clk["cx"]), r1(clk["cy"])],
                "clockR": clk["r"], "clockLineWidth": clk["lw"]})
    cs = g["curtains"]
    right = cs[-1] if len(cs) > 1 else (cs[0] if cs else None)
    res["rightCurtain"] = right; res["leftCurtain"] = cs[0] if cs else None
    if right:
        res["clockXrightCurtain"] = inter(cb, right)
        res["clockRightVsCurtainLeft"] = r1(right["x"] - (cb["x"] + cb["w"]))
        # 像素：右帘矩形内的挂钟描边色 #262b42（排除帘子自身描边：帘无描边）
        n_dark, dark_pts = v.mask_count(right, hex2rgb("#262b42"), tol=4)
        res["pixelDarkPxInCurtain"] = n_dark
        if dark_pts:
            xs = [p[0] for p in dark_pts]; ys = [p[1] for p in dark_pts]
            res["pixelDarkBBoxInCurtainCss"] = {"x": r1(min(xs) / v.dsf), "y": r1(min(ys) / v.dsf),
                                                "w": r1((max(xs) - min(xs) + 1) / v.dsf), "h": r1((max(ys) - min(ys) + 1) / v.dsf)}
        # 钟面米色像素进入帘子
        n_face, _ = v.mask_count(right, hex2rgb("#e8e2d0"), tol=4)
        res["pixelClockFacePxInCurtain"] = n_face
    if g["window"]:
        res["clockXwindow"] = inter(cb, g["window"])
    if g["aqua"]:
        res["clockXaqua"] = inter(cb, g["aqua"])
    if g["board_outer"]:
        res["clockXboard"] = inter(cb, g["board_outer"])
    return res

OUT["fix3_clock"] = {k: clock_analysis(V[k], G[k]) for k in ["390", "375", "1280"]}

# ---------------- 任务条浮层 ----------------
q390 = EV["questBand"]
q375 = SUPP.get("questBand375", {})
q1280 = SUPP.get("questBand1280", {})
def questview(tag, canvas, rect, overlap, inBand=None, belowBand=None):
    return {"tag": tag, "questRect": rect, "overlapCanvas": overlap,
            "pctOfCanvas": r2(100 * (overlap["area"] if overlap else 0) / (canvas["w"] * canvas["h"])),
            "deadBandH": r1(overlap["h"]) if overlap else None, "canvas": canvas,
            "inBand": inBand, "belowBand": belowBand,
            "pointerEvents": (q390.get("quest") or {}).get("pointerEvents")}
OUT["questOverlay"] = {
    "390": questview("390", q390["canvas"], q390["quest"]["rect"], q390["questOverlapCanvas"], q390["inBand"], q390["belowBand"]),
    "375": questview("375", q375.get("canvas"), (q375.get("quest") or {}).get("rect"), q375.get("overlap"), q375.get("inBand"), q375.get("belowBand")),
    "1280": questview("1280", q1280.get("canvas"), (q1280.get("quest") or {}).get("rect"), q1280.get("overlap"), q1280.get("inBand"), q1280.get("belowBand")),
}
# 浮层盖住哪些场景对象（用 390 boot 帧几何）
g0 = G["390boot"]; qr = q390["quest"]["rect"]
covered = []
for name, rect in [("chandelier_cord", g0["chandelier_cord"]), ("chandelier_shade", g0["chandelier_shade"]),
                   ("window", g0["window"]), ("leftCurtain", g0["curtains"][0] if g0["curtains"] else None),
                   ("rightCurtain", g0["curtains"][-1] if len(g0["curtains"]) > 1 else None)]:
    if rect:
        o = inter(qr, rect)
        if o and o["positive"]:
            covered.append({"scene": name, "overlap": o, "coveredPctOfScene": r1(100 * o["area"] / (rect["w"] * rect["h"]))})
OUT["questOverlay"]["coveredSceneObjects390"] = covered

# ---------------- P3 ----------------
p3 = {}
# 1) 便签文字
def note_analysis(v, g):
    res = {"tag": v.tag}
    sticky = g["sticky"]; outer = g["board_outer"]
    res["sticky"] = sticky
    if not sticky:
        return res
    txts = [t for t in v.texts if t["kind"] == "t" and "system-ui" in t["font"]]
    # 便签文字：y 落在 sticky 内 / 其下 8px
    cand = [t for t in txts if sticky["y"] - 2 <= t["y"] <= sticky["y"] + sticky["h"] + 8]
    t = cand[0] if cand else (txts[0] if txts else None)
    res["textOp"] = {"text": t["text"] if t else None, "font": t["font"] if t else None,
                     "x": r1(t["x"]) if t else None, "y": r1(t["y"]) if t else None} if t else None
    if t:
        fs = float(t["font"].split("px")[0].split()[-1])
        res["fontSize"] = fs
        res["textCharCount"] = len(t["text"])
        res["endsWithDanglingPunct"] = t["text"].rstrip()[-1:] in "·.,，。、;:："
        res["textTopApprox"] = r1(t["y"] - 0.86 * fs)
        res["textTopInsideSticky"] = r1((t["y"] - 0.86 * fs) - sticky["y"])
        def is_text(p):
            r, gg, b = p
            return r <= 90 and gg <= 80 and b <= 70 and r > b + 8
        tb = v.bbox_pred(sticky, is_text)
        res["pixelTextBBox"] = tb
        if tb:
            res["pixelTextRightInside"] = r1((sticky["x"] + sticky["w"]) - (tb["x"] + tb["w"]))
            res["pixelTextTopInside"] = r1(tb["y"] - sticky["y"])
            # 截断判据：可见字形 bbox 右缘 与 便签内宽 的关系
            res["stickyInnerWidth"] = r1(sticky["w"] - 4)
            res["monospace11pxWidth"] = r1(11 * len(t["text"]))
    return res
p3["boardNote"] = {k: note_analysis(V[k], G[k]) for k in ["390", "1280"] if k in V}

# 2) 猫窝阴影条
def catbed_analysis(v, g):
    res = {"tag": v.tag, "ground": v.ground}
    bed, base, rim, shadow = g["catbed_outline"], g["catbed_base"], g["catbed_rim"], g["catbed_shadow"]
    res.update({"bed": bed, "base": base, "rim": rim, "shadow": shadow})
    if bed: res["bedBottomVsGround"] = r1((bed["y"] + bed["h"]) - v.ground)
    if shadow and bed:
        res["shadowTopMinusBedBottom"] = r1(shadow["y"] - (bed["y"] + bed["h"]))
        res["shadowTopVsGround"] = r1(shadow["y"] - v.ground)
        res["shadowBottomVsGround"] = r1((shadow["y"] + shadow["h"]) - v.ground)
    if bed and g["desk_legs"]:
        res["legBedGapMin"] = r1(min(dist_rect(L, bed) for L in g["desk_legs"]))
        res["legXbed"] = [o for o in (inter(L, bed) for L in g["desk_legs"]) if o and o["positive"]]
    # 像素：窝最低可见像素行 vs 地面
    if bed:
        roi = {"x": bed["x"] - 2, "y": bed["y"] - 2, "w": bed["w"] + 4, "h": (v.ground - bed["y"]) + 18}
        cols = [hex2rgb("#a4643f"), hex2rgb("#c47a4f"), hex2rgb("#262b42")]
        def is_bed(p): return any(all(abs(p[i] - c[i]) <= 2 for i in range(3)) for c in cols)
        bb = v.bbox_pred(roi, is_bed)
        if bb:
            res["pixelBedBottomCss"] = r1(bb["y"] + bb["h"])
            res["pixelBedBottomVsGround"] = r1((bb["y"] + bb["h"]) - v.ground)
        flo = hex2rgb("#6a584a"); shadow_col = hex2rgb("#262b42")
        blend = tuple(int(round(flo[i] * 0.76 + shadow_col[i] * 0.24)) for i in range(3))
        roi2 = {"x": bed["x"] - 2, "y": v.ground - 2, "w": bed["w"] + 4, "h": 28}
        def is_sh(p): return all(abs(p[i] - blend[i]) <= 3 for i in range(3)) and p[0] > 55
        sb = v.bbox_pred(roi2, is_sh)
        res["pixelShadowBBox"] = sb
        if sb and bb: res["pixelShadowGapCss"] = r1(sb["y"] - (bb["y"] + bb["h"]))
    return res
p3["catbed"] = {k: catbed_analysis(V[k], G[k]) for k in ["390", "375", "1280"]}

# 3) 精力胶囊 / FAB 角标
def badge_analysis(v, ui):
    fab = ui["fabs"]; out = {}
    for f in fab:
        cx = f["x"] + f["w"] / 2; cy = f["y"] + f["h"] / 2; rad = min(f["w"], f["h"]) / 2
        for b in f.get("badges", []):
            br = {"x": b["x"], "y": b["y"], "w": b["w"], "h": b["h"]}
            corners = [(br["x"], br["y"]), (br["x"] + br["w"], br["y"]), (br["x"], br["y"] + br["h"]), (br["x"] + br["w"], br["y"] + br["h"])]
            over = max(math.hypot(px - cx, py - cy) - rad for px, py in corners)
            color = {"energy-badge": "#8be28b", "talent-badge": "#ffd76e", "arcade-badge": "#7ec8ff"}.get(b["cls"], "#ffffff")
            n, pts = v.mask_count(br, hex2rgb(color), tol=8)
            outside = [p for p in pts if math.hypot(p[0] / v.dsf - cx, p[1] / v.dsf - cy) > rad + 0.01]
            maxd = max([math.hypot(p[0] / v.dsf - cx, p[1] / v.dsf - cy) - rad for p in pts] or [0])
            out[f["id"] + "/" + b["cls"]] = {
                "fib": {"x": r1(f["x"]), "y": r1(f["y"]), "w": r1(f["w"]), "h": r1(f["h"])},
                "badge": {"x": r1(b["x"]), "y": r1(b["y"]), "w": r1(b["w"]), "h": r1(b["h"])},
                "bboxProtrusion": r1(max(max(0, f["x"] - br["x"]), max(0, br["x"] + br["w"] - (f["x"] + f["w"])),
                                     max(0, f["y"] - br["y"]), max(0, br["y"] + br["h"] - (f["y"] + f["h"])))),
                "circleOverhangGeom": r1(max(0, over)), "badgePx": n,
                "outsideCirclePxDevice": len(outside), "maxOutsideCirclePx": r1(max(0, maxd)),
                "insideBadgeRect": b.get("inside")}
    return out
p3["fabBadges"] = {k: badge_analysis(V[k], EV["viewports"]["v" + k]["ui"]) for k in ["390", "375", "1280"]}

# 4) 老板选中行亮度
def boss_picked_analysis(shot, resultUi, tag):
    im = Image.open(os.path.join(DIR, shot)).convert("RGB")
    dsf = im.width / (resultUi.get("vw") or 390)
    btns = resultUi.get("panelButtons") or []
    if len(btns) < 2:
        return {"tag": tag, "error": "no buttons"}
    picked = [b for b in btns if b.get("cls") == "picked"]
    others = [b for b in btns if b.get("cls") != "picked"]
    def mean_color(b):
        # 取左右两侧内边距带，避开中间文字
        xs, ys = [], []
        for (x0, x1) in ((b["x"] + 6, b["x"] + 18), (b["x"] + b["w"] - 18, b["x"] + b["w"] - 6)):
            for x in range(int(x0 * dsf), int(x1 * dsf)):
                for y in range(int((b["y"] + 8) * dsf), int((b["y"] + b["h"] - 8) * dsf)):
                    if 0 <= x < im.width and 0 <= y < im.height:
                        xs.append(im.getpixel((x, y)))
        if not xs: return None
        m = tuple(sum(c[i] for c in xs) / len(xs) for i in range(3))
        lum = 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]
        return {"rgb": [r1(v) for v in m], "luminance": r1(lum), "n": len(xs)}
    res = {"tag": tag, "shot": shot, "picked": [mean_color(b) for b in picked], "others": [mean_color(b) for b in others],
           "pickedRects": [{k: b[k] for k in ("x", "y", "w", "h")} for b in picked],
           "otherRects": [{k: b[k] for k in ("x", "y", "w", "h")} for b in others]}
    if res["picked"] and res["others"] and res["picked"][0] and res["others"][0]:
        p = res["picked"][0]; o = res["others"][0]
        res["luminanceRatio"] = r3(p["luminance"] / max(1e-6, o["luminance"]))
        res["deltaLuminance"] = r1(p["luminance"] - o["luminance"])
        # 相邻行对比：若相邻未选中行颜色也不同（隔行底色），取平均
        if len(res["others"]) > 1:
            res["pickedRatioVsAvgOthers"] = r3(p["luminance"] / (sum(x["luminance"] for x in res["others"]) / len(res["others"])))
    return res
p3["bossPicked"] = {"main390": boss_picked_analysis("A13-boss-result-390.png", EV["boss"]["round1"]["resultUi"], "390-main"),
                    "cssFilter": "brightness(1.15) + scale(0.98)（src/style.css .boss-opts button.picked）"}
if SUPP.get("bossCorrect"):
    p3["bossPicked"]["correctRounds"] = [
        {**boss_picked_analysis(f"D0{2 + i}-boss-result-390.png", b["resultUi"], f"supp-correct-{i + 1}"),
         "resultText": b["resultText"], "visibleMs": b["visibleMs"]}
        for i, b in enumerate(SUPP["bossCorrect"]) if os.path.exists(os.path.join(DIR, f"D0{2 + i}-boss-result-390.png"))]

# 5) FAB 网格压地毯
def fab_grid_layout(ui, g):
    grid = ui["fabsGrid"]; rug = g["rug_outer"]
    res = {"grid": grid, "rug": rug, "gridXrug": inter(grid, rug) if rug else None}
    if rug and grid:
        o = inter(grid, rug)
        res["gridXrugArea"] = o["area"] if o else 0
    return res
p3["fabRug"] = {k: fab_grid_layout(EV["viewports"]["v" + k]["ui"], G[k]) for k in ["390", "375", "1280"]}

# 6) 吊灯罩压窗/帘
def chandelier_analysis(v, g):
    res = {"tag": v.tag}
    sh = g["chandelier_shade"]
    if not sh: return res
    res["shade"] = sh
    for name in ["window", "window_top"]:
        if g.get(name): res["shadeX" + name] = inter(sh, g[name])
    if g["curtains"]:
        res["shadeXcurtains"] = [inter(sh, c) for c in g["curtains"]]
        res["shadePctOfRightCurtain"] = r1(100 * ((inter(sh, g["curtains"][-1]) or {}).get("area", 0)) / max(1, g["curtains"][-1]["w"] * g["curtains"][-1]["h"])) if len(g["curtains"]) > 1 else None
    if g["window"]:
        n, _ = v.mask_count(g["window"], hex2rgb("#4b5271"), tol=6)
        res["pixelShadePxInWindowRect"] = n
    if len(g["curtains"]) > 1:
        n2, _ = v.mask_count(g["curtains"][-1], hex2rgb("#4b5271"), tol=6)
        res["pixelShadePxInRightCurtain"] = n2
    return res
p3["chandelier"] = {k: chandelier_analysis(V[k], G[k]) for k in ["390", "375", "1280"]}

# ---------------- 通用：人物/显示器/贴地/互穿/像素 ----------------
def general(v, g):
    res = {"tag": v.tag}
    worker, pc, desk, edge = g["worker"], g["pc"], g["desk"], g["desk_edge"]
    if worker and desk:
        board_bottom = (desk["y"] + desk["h"]) + (edge["h"] if edge else 0)
        res["workerBottomVsDeskBoardBottom"] = r1((worker["y"] + worker["h"]) - board_bottom)
        x0 = worker["x"] + 3
        x1 = (pc["x"] if pc else worker["x"] + worker["w"])
        if x1 > x0 + 5:
            band = {"x": x0, "y": desk["y"], "w": x1 - x0, "h": desk["h"] + (edge["h"] if edge else 0)}
            n, _ = v.mask_count(band, (0, 0, 0), tol=2)
            res["pixelBlackInDeskBoard"] = n
            below = {"x": worker["x"] + 3, "y": band["y"] + band["h"] + 1, "w": max(1, worker["w"] - 6),
                     "h": max(1, (v.ground or band["y"] + 20) - (band["y"] + band["h"]) - 2)}
            n2, pts2 = v.mask_count(below, (0, 0, 0), tol=2)
            res["pixelBlackBelowDeskBoard"] = n2
    res["monitorXworker"] = inter(pc, worker) if pc and worker else None
    # 精灵整数倍
    sp = []
    for s in v.sprites:
        k = s["w"] / s["sw"] if s["sw"] else None
        sp.append({"name": s["name"], "src": [s["sw"], s["sh"]], "destCss": [r1(s["w"]), r1(s["h"])],
                   "kCssPerSrcPx": r2(k), "integer": abs(k - round(k)) < 1e-6 if k else None,
                   "destDevice": [r1(s["w"] * v.dsf), r1(s["h"] * v.dsf)]})
    res["sprites"] = sp
    gr = v.ground
    res["grounding"] = {
        "coolerBottomVsGround": r1((g["cooler"]["y"] + g["cooler"]["h"]) - gr) if g["cooler"] else None,
        "fridgeBottomVsGround": r1((g["fridge"]["y"] + g["fridge"]["h"]) - gr) if g["fridge"] else None,
        "plantPotBottomVsGround": r1((g["plant_pot"]["y"] + g["plant_pot"]["h"]) - gr) if g["plant_pot"] else None,
        "catbedBottomVsGround": r1((g["catbed_outline"]["y"] + g["catbed_outline"]["h"]) - gr) if g["catbed_outline"] else None,
        "rugTopVsGround": r1(g["rug_outer"]["y"] - gr) if g["rug_outer"] else None,
        "deskLegBottomVsGround": r1((g["desk_legs"][0]["y"] + g["desk_legs"][0]["h"]) - gr) if g["desk_legs"] else None,
        "workerBottomVsGround": r1((worker["y"] + worker["h"]) - gr) if worker else None,
        "chairBottomVsGround": r1((g["chair_body"]["y"] + g["chair_body"]["h"]) - gr) if g["chair_body"] else None,
        "mugBottomVsDeskTop": r1((g["mug"]["y"] + g["mug"]["h"]) - desk["y"]) if g["mug"] and desk else None,
    }
    # 墙饰互穿
    props = {"window": g["window"], "leftCurtain": g["curtains"][0] if g["curtains"] else None,
             "rightCurtain": g["curtains"][-1] if len(g["curtains"]) > 1 else None,
             "aquarium": g["aqua"], "board": g["board_outer"], "projector": g["proj_body"],
             "chandelier": g["chandelier_shade"]}
    if g["clock"]:
        R = g["clock"]["r"] + (g["clock"]["lw"] or 0) / 2
        props["clock"] = {"x": g["clock"]["cx"] - R, "y": g["clock"]["cy"] - R, "w": 2 * R, "h": 2 * R}
    res["wallProps"] = {k: vv for k, vv in props.items() if vv}
    keys = [k for k, val in props.items() if val]
    ov = []
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            o = inter(props[keys[i]], props[keys[j]])
            if o and o["positive"]: ov.append({"a": keys[i], "b": keys[j], **o})
    res["wallOverlaps"] = ov
    # 地面/桌面道具互穿
    props2 = {"desk": desk, "worker": worker, "pc": pc, "cooler": g["cooler"], "fridge": g["fridge"],
              "plant": g["plant_pot"], "catbed": g["catbed_outline"], "lampShade": g["lamp_shade"],
              "lampPole": g["lamp_pole"], "mug": g["mug"], "files": g["files"], "chair": g["chair_body"],
              "aquarium": g["aqua"], "board": g["board_outer"], "clock": props.get("clock"),
              "window": g["window"], "rug": g["rug_outer"]}
    res["props2"] = {k: vv for k, vv in props2.items() if vv}
    ov2 = []
    keys2 = [k for k, val in props2.items() if val]
    for i in range(len(keys2)):
        for j in range(i + 1, len(keys2)):
            o = inter(props2[keys2[i]], props2[keys2[j]])
            if o and o["positive"]: ov2.append({"a": keys2[i], "b": keys2[j], **o})
    res["prop2Overlaps"] = ov2
    # 显示器挡脸（眼部白像素被压）
    if worker and pc:
        try:
            src = os.path.join(DIR, "..", "..", "public", "assets", "sprites", worker["name"])
            sheet = Image.open(src).convert("RGBA")
            row = int(worker["sy"] // 16)
            k = worker["w"] / 16
            face_pts, eye_pts = [], []
            for col in range(sheet.width // 16):
                for yy in range(3, 12):
                    for xx in range(2, 14):
                        px = sheet.getpixel((col * 16 + xx, row * 16 + yy))
                        if px[3] == 0: continue
                        sx = worker["x"] + xx * k; sy = worker["y"] + yy * k
                        face_pts.append((sx, sy))
                        if px[:3] == (255, 255, 255): eye_pts.append((sx, sy))
            inside = lambda q: pc["x"] <= q[0] + k / 2 <= pc["x"] + pc["w"] and pc["y"] <= q[1] + k / 2 <= pc["y"] + pc["h"]
            res["faceVsMonitor"] = {
                "monitorRect": {"x": r1(pc["x"]), "y": r1(pc["y"]), "w": r1(pc["w"]), "h": r1(pc["h"])},
                "workerRect": {"x": r1(worker["x"]), "y": r1(worker["y"]), "w": r1(worker["w"]), "h": r1(worker["h"])},
                "monitorLeftX": r1(pc["x"]), "workerCenterX": r1(worker["x"] + worker["w"] / 2),
                "facePixelsUnion3Frames": len(face_pts), "eyeWhiteUnion3Frames": len(eye_pts),
                "facePixelsCoveredByMonitor": sum(1 for q in face_pts if inside(q)),
                "eyePixelsCoveredByMonitor": sum(1 for q in eye_pts if inside(q)),
                "eyeCoveredDetail": [{"srcX": int((q[0] - worker["x"]) / (worker["w"] / 16)), "srcY": int((q[1] - worker["y"]) / (worker["w"] / 16))} for q in eye_pts if inside(q)][:8],
            }
        except Exception as e:
            res["faceVsMonitor"] = {"error": str(e)[:140]}
    return res
OUT["general"] = {k: general(V[k], G[k]) for k in ["390", "375", "1280"]}

# 精灵像素对齐：颜色突变是否落在源像素网格
def align_ratio(v, sprite, xmin=None, xmax=None, ymin=None, ymax=None):
    if not sprite: return None
    kdev = int(round(sprite["w"] / sprite["sw"] * v.dsf))
    x0, y0 = v.dev(sprite["x"], sprite["y"])
    x1, y1 = v.dev(sprite["x"] + sprite["w"], sprite["y"] + sprite["h"])
    xa = max(x0, v.dev(xmin, 0)[0]) if xmin is not None else x0
    xb = min(x1, v.dev(xmax, 0)[0]) if xmax is not None else x1
    ya = max(y0, v.dev(0, ymin)[1]) if ymin is not None else y0
    yb = min(y1, v.dev(0, ymax)[1]) if ymax is not None else y1
    total = aligned = 0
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
            "alignedRatio": r3(aligned / total) if total else None}
def worker_align_alpha(v, g):
    """只统计"源像素两侧都不透明"的颜色突变（排除椅子等背景透过精灵镂空产生的边）"""
    w, pc, desk = g["worker"], g["pc"], g["desk"]
    if not w or not pc or not desk: return None
    try:
        sheet = Image.open(os.path.join(DIR, "..", "..", "public", "assets", "sprites", w["name"])).convert("RGBA")
    except Exception:
        return None
    row = int(w["sy"] // 16); k = w["w"] / 16
    x0, y0 = v.dev(w["x"], w["y"])
    kdev = int(round(k * v.dsf))
    xa = v.dev(w["x"] + 8, 0)[0]; xb = v.dev(min(pc["x"] - 2, w["x"] + w["w"] - 2), 0)[0]
    ya = v.dev(0, w["y"])[1]; yb = v.dev(0, desk["y"] - 2)[1]
    opaque = set()
    for yy in range(16):
        for xx in range(16):
            # 帧内所有列取并集：只要任意帧该源像素不透明就算精灵内部
            any_opaque = any(sheet.getpixel((c * 16 + xx, row * 16 + yy))[3] > 0 for c in range(sheet.width // 16))
            if any_opaque: opaque.add((xx, yy))
    total = aligned = 0
    def is_opaque_dev(px, py):
        xx = (px - x0) // kdev; yy = (py - y0) // kdev
        return (xx, yy) in opaque
    for y in range(ya, yb):
        for x in range(xa + 1, xb):
            a = v.im.getpixel((x, y)); b = v.im.getpixel((x, y - 0)); bb = v.im.getpixel((x - 1, y))
            if a != bb and is_opaque_dev(x, y) and is_opaque_dev(x - 1, y):
                total += 1
                if (x - x0) % kdev == 0: aligned += 1
    for x in range(xa, xb):
        for y in range(ya + 1, yb):
            a = v.im.getpixel((x, y)); bb = v.im.getpixel((x, y - 1))
            if a != bb and is_opaque_dev(x, y) and is_opaque_dev(x, y - 1):
                total += 1
                if (y - y0) % kdev == 0: aligned += 1
    return {"kDevice": kdev, "transitions": total, "aligned": aligned, "alignedRatio": r3(aligned / total) if total else None}

def always_opaque_uniformity(v, sprite, exclude=()):
    if not sprite: return None
    try:
        sheet = Image.open(os.path.join(DIR, "..", "..", "public", "assets", "sprites", sprite["name"])).convert("RGBA")
    except Exception as e:
        return {"error": str(e)[:120]}
    row = int(sprite["sy"] // 16); cols = sheet.width // 16
    kdev = int(round(sprite["w"] / sprite["sw"] * v.dsf))
    x0, y0 = v.dev(sprite["x"], sprite["y"])
    checked = uniform = 0; bad = []
    for yy in range(16):
        for xx in range(16):
            always = True
            for c in range(cols):
                if sheet.getpixel((c * 16 + xx, row * 16 + yy))[3] == 0: always = False; break
            if not always: continue
            colors = set()
            skip = False
            for dy in range(kdev):
                for dx in range(kdev):
                    px = x0 + xx * kdev + dx; py = y0 + yy * kdev + dy
                    if not (0 <= px < v.im.width and 0 <= py < v.im.height): continue
                    cssx, cssy = px / v.dsf, py / v.dsf
                    for ex in exclude:
                        if ex and ex["x"] - 0.5 <= cssx <= ex["x"] + ex["w"] + 0.5 and ex["y"] - 0.5 <= cssy <= ex["y"] + ex["h"] + 0.5:
                            skip = True
                    colors.add(v.im.getpixel((px, py)))
            if skip: continue
            checked += 1
            if len(colors) == 1: uniform += 1
            else: bad.append([xx, yy, len(colors)])
    return {"kDevice": kdev, "alwaysOpaqueBlocks": checked, "uniform": uniform,
            "uniformRatio": r3(uniform / checked) if checked else None, "badSample": bad[:8]}

def worker_uniformity(v, g):
    w = g["worker"]
    if not w: return None
    desk = g["desk"]
    excl = [g["pc"]]
    if desk:
        edge = g["desk_edge"]
        excl.append({"x": desk["x"], "y": desk["y"], "w": desk["w"], "h": desk["h"] + (edge["h"] if edge else 0)})
    return always_opaque_uniformity(v, w, exclude=excl)
OUT["general"]["opaqueUniformity"] = {k: {"cooler": always_opaque_uniformity(V[k], G[k]["cooler"]),
                                          "pc": always_opaque_uniformity(V[k], G[k]["pc"]),
                                          "workerUnoccluded": worker_uniformity(V[k], G[k])}
                                      for k in ["390", "375", "1280"]}

OUT["general"]["spriteAlign"] = {k: {"cooler": align_ratio(V[k], G[k]["cooler"]), "pc": align_ratio(V[k], G[k]["pc"]),
                                     "workerCleanRegion": worker_align_alpha(V[k], G[k])} for k in ["390", "375", "1280"]}
OUT["general"]["sprites"] = {k: G[k] and [{"name": sp["name"], "src": [sp["sw"], sp["sh"]], "destCss": [r1(sp["w"]), r1(sp["h"])],
                                           "k": r2(sp["w"] / sp["sw"]), "integer16": abs((sp["w"] / sp["sw"]) - round(sp["w"] / sp["sw"])) < 1e-6}
                                          for sp in V[k].sprites] for k in ["390", "375", "1280"]}

# ---------------- 布局 / 1280 空白 / FAB ----------------
layout = {}
for tag, key in (("390", "v390"), ("375", "v375"), ("1280", "v1280")):
    ui = EV["viewports"][key]["ui"]; app = ui["app"]; vp = ui["vw"]
    layout[tag] = {"app": app, "viewportW": vp, "leftBlank": r1(app["x"]), "rightBlank": r1(vp - (app["x"] + app["w"])),
                   "canvas": ui["canvas"], "shop": ui["shop"], "hud": ui["hud"], "fabsGrid": ui["fabsGrid"]}
layout["canvasHeights"] = {
    "390_boot_questVisible": {"canvas": EV["viewports"]["v390-boot"]["probe"]["canvas"]["h"], "shop": EV["viewports"]["v390-boot"]["probe"]["shop"]["h"],
                              "hud": EV["viewports"]["v390-boot"]["probe"]["hud"]["h"], "cardH": EV["viewports"]["v390-boot"]["probe"]["cards"][0]["h"]},
    "390_after_firstBuy": {"canvas": EV["firstBuy"]["after"]["probe"]["canvas"]["h"], "shop": EV["firstBuy"]["after"]["probe"]["shop"]["h"],
                           "hud": EV["firstBuy"]["after"]["probe"]["hud"]["h"], "cardH": EV["firstBuy"]["after"]["probe"]["cards"][0]["h"]},
    "390_decorated": {"canvas": EV["viewports"]["v390"]["probe"]["canvas"]["h"], "shop": EV["viewports"]["v390"]["probe"]["shop"]["h"],
                      "hud": EV["viewports"]["v390"]["probe"]["hud"]["h"], "cardH": EV["viewports"]["v390"]["probe"]["cards"][0]["h"]},
    "375": {"canvas": EV["viewports"]["v375"]["probe"]["canvas"]["h"], "shop": EV["viewports"]["v375"]["probe"]["shop"]["h"],
            "hud": EV["viewports"]["v375"]["probe"]["hud"]["h"], "cardH": EV["viewports"]["v375"]["probe"]["cards"][0]["h"]},
    "1280": {"canvas": EV["viewports"]["v1280"]["probe"]["canvas"]["h"], "shop": EV["viewports"]["v1280"]["probe"]["shop"]["h"],
             "hud": EV["viewports"]["v1280"]["probe"]["hud"]["h"], "cardH": EV["viewports"]["v1280"]["probe"]["cards"][0]["h"]},
}
if SUPP.get("jump375"):
    layout["375_firstBuy"] = {"beforeCanvas": SUPP["jump375"]["beforeProbe2"]["canvas"]["h"],
                              "afterCanvas": SUPP["jump375"]["afterProbe"]["canvas"]["h"],
                              "beforeShop": SUPP["jump375"]["beforeProbe2"]["shop"]["h"],
                              "afterShop": SUPP["jump375"]["afterProbe"]["shop"]["h"],
                              "beforeCardH": SUPP["jump375"]["before"]["cardH"], "afterCardH": SUPP["jump375"]["after"]["cardH"]}
if SUPP.get("jump1280"):
    layout["1280_firstBuy"] = {"beforeCanvas": SUPP["jump1280"]["beforeProbe2"]["canvas"]["h"],
                               "afterCanvas": SUPP["jump1280"]["afterProbe"]["canvas"]["h"],
                               "beforeShop": SUPP["jump1280"]["beforeProbe2"]["shop"]["h"],
                               "afterShop": SUPP["jump1280"]["afterProbe"]["shop"]["h"],
                               "beforeCardH": SUPP["jump1280"]["before"]["cardH"], "afterCardH": SUPP["jump1280"]["after"]["cardH"]}
OUT["layout"] = layout

# ---------------- 手感 ----------------
feel = {
    "tapLatency390": EV["taps"]["latency"], "tapDispatchAvgMs": EV["taps"]["dispatchAvgMs"],
    "tapLatency375": EV["latency"].get("v375"),
    "hudThrottleMs": {"median": EV["taps"]["latency"]["hudMedian"], "p90": EV["taps"]["latency"]["hudP90"], "max": EV["taps"]["latency"]["hudMax"]},
    "nextFrameMs": {"median": EV["taps"]["latency"]["rafMedian"], "p90": EV["taps"]["latency"]["rafP90"]},
    "panels": {k: {"openMs": (v.get("openMs") if isinstance(v, dict) else None), "closeMs": (v.get("closeMs") if isinstance(v, dict) else None),
                   "wallOpenMs": (v.get("wallOpenMs") if isinstance(v, dict) else None)} for k, v in EV["panels"].items()},
    "cardsCloseMs": (EV["cards"].get("closeMs") or {}).get("sinceDown"),
    "bossVisibleMs": [EV["boss"]["round1"]["visibleMs"], EV["boss"]["round2"]["visibleMs"]] + [b.get("visibleMs") for b in SUPP.get("bossCorrect", [])],
    "bossSettleMs": [EV["boss"]["round1"]["settleMs"], EV["boss"]["round2"]["settleMs"]] + [b.get("settleMs") for b in SUPP.get("bossCorrect", [])],
    "inputKinds": {},
}
for r in EV.get("inputLog", []):
    feel["inputKinds"][r["kind"]] = feel["inputKinds"].get(r["kind"], 0) + 1
feel["screenshotDiscipline"] = {"total": len(EV["shots"]), "retakes": sum(1 for s in EV["shots"] if s.get("attempt", 1) > 1),
                                "scene": sum(1 for s in EV["shots"] if s["type"] == "scene"),
                                "panel": sum(1 for s in EV["shots"] if s["type"] == "panel"),
                                "instant": sum(1 for s in EV["shots"] if s["type"] == "instant-scene")}
OUT["feel"] = feel

OUT["p3"] = p3
OUT["warnings"] = WARN
json.dump(OUT, open(os.path.join(DIR, "metrics.json"), "w"), ensure_ascii=False, indent=1)

def pr(k, v): print(f"{k}: {json.dumps(v, ensure_ascii=False)}")
print("=== 首购跳变 ===")
pr("canvas", [fb["canvasBefore"]["h"], fb["canvasAfter"]["h"], fb["canvasDeltaH"]])
pr("shop", [fb["shopBefore"]["h"], fb["shopAfter"]["h"], fb["shopDeltaH"]])
pr("hud", [fb["hudBefore"]["h"], fb["hudAfter"]["h"], fb["hudDeltaH"]])
pr("fabs", [fb["fabsBefore"]["y"], fb["fabsAfter"]["y"], fb["fabsDeltaY"]])
pr("groundFrame", [fb["groundFrameBefore"], fb["groundFrameAfter"], fb["groundDeltaFrame"]])
pr("groundImage", [fb["groundImageBefore"], fb["groundImageAfter"], fb["groundDeltaImage"]])
pr("landmarkDeltaY", fb["landmarkDeltaY"])
pr("cardH", [fb["cardHBefore"][0], fb["cardHAfter"][0]])
pr("coffeeNext", [fb["coffeeNextBefore"], fb["coffeeNextAfter"]])
pr("jumpFrames", fb["jumpFrames"]); pr("worstJump", fb["worstJump"])
pr("childProbe", {"beforeCardH": fb["childProbe"].get("before2", {}).get("cardH"), "afterCardH": fb["childProbe"].get("after", {}).get("cardH"),
                  "nextH": [fb["childProbe"].get("before2", {}).get("shopNext"), fb["childProbe"].get("after", {}).get("shopNext")],
                  "levelCss": fb["childProbe"].get("before2", {}).get("level", {}).get("css")})
pr("jump375", {k: layout.get("375_firstBuy", {}).get(k) for k in ("beforeCanvas", "afterCanvas", "beforeShop", "afterShop", "beforeCardH", "afterCardH")})
pr("jump1280", {k: layout.get("1280_firstBuy", {}).get(k) for k in ("beforeCanvas", "afterCanvas", "beforeShop", "afterShop", "beforeCardH", "afterCardH")})
print("=== 任务条浮层 ===")
for k, q in OUT["questOverlay"].items():
    if k in ("390", "375", "1280"):
        pr(k, {"rect": q["questRect"], "overlap": q["overlapCanvas"], "pct": q["pctOfCanvas"], "inBand": q["inBand"] and q["inBand"]["clicksDelta"],
               "below": q["belowBand"] and q["belowBand"]["clicksDelta"], "pe": q["pointerEvents"]})
pr("coveredScene390", OUT["questOverlay"]["coveredSceneObjects390"])
print("=== 修复2 台灯 ===")
for k, x in OUT["fix1_lamp"].items():
    pr(k, {kk: x.get(kk) for kk in ["shade", "pole", "poleBottomVsDeskTop", "poleVisibleRatio", "shadeVisibleRatio", "poleXpc", "shadeXpc",
                                    "shadeXworker", "poleXworker", "poleGeomHiddenRatio", "shadeXwindow", "shadeXchandelier_shade", "poleHiddenBy_pc"]})
print("=== 修复3 挂钟 ===")
for k, x in OUT["fix3_clock"].items():
    pr(k, {kk: x.get(kk) for kk in ["clockBBoxWithStroke", "rightCurtain", "clockXrightCurtain", "clockRightVsCurtainLeft",
                                    "pixelDarkPxInCurtain", "pixelClockFacePxInCurtain"]})
print("=== P3 ===")
for k, x in p3["fabBadges"].items():
    pr("badges-" + k, x)
pr("bossPicked", p3["bossPicked"])
for k, x in p3["fabRug"].items(): pr("fabRug-" + k, {"gridXrug": x["gridXrug"], "area": x["gridXrugArea"]})
for k, x in p3["chandelier"].items():
    pr("chandelier-" + k, {kk: x.get(kk) for kk in ["shade", "shadeXwindow", "shadeXwindow_top", "shadeXcurtains", "pixelShadePxInWindowRect", "pixelShadePxInRightCurtain"]})
for k, x in p3["catbed"].items():
    pr("catbed-" + k, {kk: x.get(kk) for kk in ["bedBottomVsGround", "shadowTopMinusBedBottom", "shadowTopVsGround", "pixelShadowGapCss", "legBedGapMin"]})
for k, x in p3["boardNote"].items():
    pr("note-" + k, {kk: x.get(kk) for kk in ["sticky", "textOp", "fontSize", "textCharCount", "endsWithDanglingPunct", "pixelTextBBox", "pixelTextRightInside"]})
print("=== 通用 ===")
for k, x in OUT["general"].items():
    if k == "spriteAlign": continue
    pr(k, {kk: x.get(kk) for kk in ["workerBottomVsDeskBoardBottom", "pixelBlackInDeskBoard", "pixelBlackBelowDeskBoard",
                                    "monitorXworker", "grounding", "wallOverlaps", "prop2Overlaps", "faceVsMonitor"]})
pr("spriteAlign", OUT["general"]["spriteAlign"])
pr("sprites", OUT["general"]["sprites"])
pr("opaqueUniformity", OUT["general"]["opaqueUniformity"])
print("=== 布局 ===")
pr("layout", {k: {kk: layout[k].get(kk) for kk in ("leftBlank", "rightBlank", "app")} for k in ("390", "375", "1280")})
pr("canvasHeights", layout["canvasHeights"])
print("=== 手感 ===")
pr("feel", {k: feel[k] for k in ("tapLatency390", "tapDispatchAvgMs", "hudThrottleMs", "nextFrameMs", "panels", "cardsCloseMs", "bossVisibleMs", "inputKinds", "screenshotDiscipline")})
if WARN: print("WARN:", WARN)