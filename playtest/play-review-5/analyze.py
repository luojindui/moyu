#!/usr/bin/env python3
# 第五轮验收（v1.0.9）量测：真实渲染帧 draw-call + 真实截图 PNG。
# 坐标：frame 内记录 = 画布内 CSS px；页面 CSS = canvas.x/y + 参数；设备像素 = CSS * dsf(2)
import json, os, math
from PIL import Image
from metrics_lib import (r1, r2, r3, hex2rgb, inter, gap_v, dist_rect, is_poleish, View, build, WARN)

DIR = os.path.dirname(os.path.abspath(__file__))
EV = json.load(open(os.path.join(DIR, "evidence.json")))
SUPP = json.load(open(os.path.join(DIR, "supp.json")))
PROBE = json.load(open(os.path.join(DIR, "probe.json")))
R4 = json.load(open(os.path.join(DIR, "..", "play-review-4", "metrics.json"))) if os.path.exists(os.path.join(DIR, "..", "play-review-4", "metrics.json")) else {}
OUT = {"tags": {}, "geom": {}, "firstBuy": {}, "questOverlay": {}, "fix3_lamp": {}, "fix4_boss": {},
       "p3": {}, "general": {}, "layout": {}, "feel": {}, "notes": [], "baseline_v108": {}}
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

def addv(key, canvas, frame, image, vw):
    if not canvas or not image or not os.path.exists(os.path.join(DIR, image)):
        return None
    v = mk(key, canvas, frame or [], image, vw)
    # 与第四轮一致：优先用截图反查的真实设备原点；偏差 > 2.5px 才强制
    if abs((v.oy or 0) - canvas["y"] * v.dsf) > 2.5 or abs((v.ox or 0) - canvas["x"] * v.dsf) > 2.5:
        v.ox = canvas["x"] * v.dsf; v.oy = canvas["y"] * v.dsf; v.forcedOrigin = True
    else:
        v.forcedOrigin = False
    return v

V = {}
def reg(key, canvas, frame, image, vw):
    v = addv(key, canvas, frame, image, vw)
    if v: V[key] = v

b = EV["viewports"]
reg("390boot", b["v390-boot"]["ui"]["canvas"], b["v390-boot"]["frame"], "A00-main-boot-390.png", b["v390-boot"]["ui"]["vw"])
reg("390pre", EV["firstBuy"]["before"]["probe"]["canvas"], EV["firstBuy"]["before"]["frame"], "A03-first-buy-before-390.png", 390)
reg("390post", EV["firstBuy"]["after"]["probe"]["canvas"], EV["firstBuy"]["after"]["frame"], "A04-first-buy-after-390.png", 390)
reg("390", b["v390"]["ui"]["canvas"], b["v390"]["frame"], "A11-main-decorated-390.png", b["v390"]["ui"]["vw"])
reg("390boss", b["v390-after-boss"]["ui"]["canvas"], b["v390-after-boss"]["frame"], "A16-main-after-boss-390.png", b["v390-after-boss"]["ui"]["vw"])
reg("375", SUPP["viewports"]["v375"]["ui"]["canvas"], SUPP["viewports"]["v375"]["frame"], "B01-main-375.png", 375)
reg("1280", SUPP["viewports"]["v1280"]["ui"]["canvas"], SUPP["viewports"]["v1280"]["frame"], "C01-main-1280.png", 1280)
reg("375quest", SUPP["questBand375"]["canvas"], SUPP["questBand375"]["frame"], "B00-quest-overlay-375.png", 375)
reg("1280quest", SUPP["questBand1280"]["canvas"], SUPP["questBand1280"]["frame"], "C00-quest-overlay-1280.png", 1280)
reg("375pre", SUPP["jump375"]["before2Probe"]["canvas"], SUPP["jump375"]["before2Frame"], "B02b-first-buy-before2-375.png", 375)
reg("375post", SUPP["jump375"]["afterProbe"]["canvas"], SUPP["jump375"]["afterFrame"], "B03-first-buy-after-375.png", 375)
reg("1280pre", SUPP["jump1280"]["before2Probe"]["canvas"], SUPP["jump1280"]["before2Frame"], "C02b-first-buy-before2-1280.png", 1280)
reg("1280post", SUPP["jump1280"]["afterProbe"]["canvas"], SUPP["jump1280"]["afterFrame"], "C03-first-buy-after-1280.png", 1280)
reg("375extra", SUPP["extra375"]["after"]["probe"]["canvas"], SUPP["extra375"]["after"]["frame"], "B04-after-extra-buys-375.png", 375)
reg("1280extra", SUPP["extra1280"]["after"]["probe"]["canvas"], SUPP["extra1280"]["after"]["frame"], "C04-after-extra-buys-1280.png", 1280)
reg("prod390", SUPP["prod"]["ui"]["canvas"], SUPP["prod"]["frame"], "E01-online-main-390.png", SUPP["prod"]["ui"]["vw"])
DEC = json.load(open(os.path.join(DIR, "decor.json"))) if os.path.exists(os.path.join(DIR, "decor.json")) else None
if DEC:
    reg("375decor", DEC["viewports"]["v375"]["ui"]["canvas"], DEC["viewports"]["v375"]["frame"], "B05-decorated-375.png", 375)
    reg("1280decor", DEC["viewports"]["v1280"]["ui"]["canvas"], DEC["viewports"]["v1280"]["frame"], "C05-decorated-1280.png", 1280)

for k, v in V.items():
    OUT["tags"][k] = {"canvas": v.canvas, "scale": v.scale, "u_css": round(v.u, 2) if v.u else None, "ground": v.ground,
                      "imageGround": v.image_ground, "image": v.image_path.split("/")[-1],
                      "forcedOrigin": getattr(v, "forcedOrigin", False)}

def decor_key(tag):
    return {"390": "390", "375": "375decor", "1280": "1280decor"}[tag]
def decor_ui(tag):
    if tag == "390": return EV["viewports"]["v390"]["ui"]
    if DEC: return DEC["viewports"]["v" + tag]["ui"]
    return EV["viewports"]["v" + tag]["ui"]

# ---------------- 几何（同第四轮；渲染对象与 z 序有改动，几何键不变） ----------------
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

G = {k: (geom(v) if (v.rects or v.sprites) else {}) for k, v in V.items()}
def ser(o):
    if isinstance(o, dict): return {k: (r2(vv) if isinstance(vv, float) else ser(vv)) for k, vv in o.items()}
    if isinstance(o, list): return [ser(x) for x in o]
    if isinstance(o, float): return r2(o)
    return o
OUT["geom"] = {k: ser(g) for k, g in G.items()}

# ---------------- 上轮基线（v1.0.8 第四轮 metrics） ----------------
if R4:
    fb4 = R4.get("firstBuy", {})
    OUT["baseline_v108"] = {
        "canvasBefore390": (fb4.get("canvasBefore") or {}).get("h"), "canvasAfter390": (fb4.get("canvasAfter") or {}).get("h"),
        "shopBefore390": (fb4.get("shopBefore") or {}).get("h"), "shopAfter390": (fb4.get("shopAfter") or {}).get("h"),
        "cardHBefore390": fb4.get("cardHBefore"), "cardHAfter390": fb4.get("cardHAfter"),
        "canvas390": ((R4.get("layout", {}).get("canvasHeights", {}) or {}).get("390_decorated") or {}),
        "canvas375": ((R4.get("layout", {}).get("canvasHeights", {}) or {}).get("375") or {}),
        "canvas1280": ((R4.get("layout", {}).get("canvasHeights", {}) or {}).get("1280") or {}),
        "questOverlay390": (R4.get("questOverlay", {}) or {}).get("390"),
        "lampPct": {k: (R4.get("fix1_lamp", {}).get(k) or {}).get("poleVisiblePct") for k in ("390", "375", "1280")},
        "bossPicked": (R4.get("p3", {}) or {}).get("bossPicked", {}),
        "canvasHeights": R4.get("layout", {}).get("canvasHeights"),
    }

# ---------------- 修复 1：首购布局不再跳 ----------------
def layout_of(probe, child):
    return {"canvas": (probe.get("canvas") or {}).get("h"), "canvasY": (probe.get("canvas") or {}).get("y"),
            "shop": (probe.get("shop") or {}).get("h"), "hud": (probe.get("hud") or {}).get("h"),
            "fabsY": (probe.get("fabs") or {}).get("y"), "questH": ((probe.get("quest") or {}).get("rect") or {}).get("h"),
            "cardH": (child or {}).get("cardH"), "shopNext": (child or {}).get("shopNext")}

def ground_from_image(v):
    if not v: return None
    im, dsf = v.im, v.dsf
    x = int(round((v.canvas["x"] + 4.5) * dsf))
    y0 = int(round(v.canvas["y"] * dsf)); y1 = int(round((v.canvas["y"] + v.canvas["h"]) * dsf))
    for y in range(y0, min(im.height, y1)):
        if im.getpixel((x, y)) in v.floor_colors:
            return round(y / dsf, 2)
    return None

def landmarks(v, g):
    d = {}
    def add(name, rect):
        if rect: d[name] = {"x": r1(rect["x"]), "y": r1(rect["y"]), "w": r1(rect["w"]), "h": r1(rect["h"])}
    add("ground", {"x": v.canvas["x"], "y": v.ground, "w": 0, "h": 0} if v.ground else None)
    add("desk", g.get("desk")); add("worker", g.get("worker")); add("pc", g.get("pc"))
    add("window", g.get("window")); add("cooler", g.get("cooler")); add("board", g.get("board_outer"))
    add("chandelier_cord", g.get("chandelier_cord"))
    return d

def fix1_one(tag, preV, postV, preProbe, postProbe, preChild, postChild, jump):
    out = {"tag": tag}
    out["before"] = layout_of(preProbe, preChild)
    out["after"] = layout_of(postProbe, postChild)
    out["delta"] = {k: (r2(out["after"][k] - out["before"][k]) if out["after"].get(k) is not None and out["before"].get(k) is not None else None)
                    for k in ("canvas", "canvasY", "shop", "hud", "fabsY", "questH", "cardH")}
    out["shopNext"] = {"before": (preChild or {}).get("shopNext"), "after": (postChild or {}).get("shopNext")}
    out["shopNextCss"] = {"before": (preChild or {}).get("level"), "after": (postChild or {}).get("level")}
    if preV and postV:
        out["ground"] = {"frameBefore": preV.ground, "frameAfter": postV.ground,
                         "imageBefore": ground_from_image(preV), "imageAfter": ground_from_image(postV)}
        out["groundDeltaFrame"] = r2((out["ground"]["frameAfter"] or 0) - (out["ground"]["frameBefore"] or 0))
        out["groundDeltaImage"] = r2((out["ground"]["imageAfter"] or 0) - (out["ground"]["imageBefore"] or 0))
        lmPre, lmPost = landmarks(preV, G.get(tag + "pre", {})), landmarks(postV, G.get(tag + "post", {}))
        out["landmarks"] = {"before": lmPre, "after": lmPost}
        out["landmarkDeltaY"] = {k: r2(lmPost[k]["y"] - lmPre[k]["y"]) for k in lmPre if k in lmPost}
    if jump:
        out["sampler"] = {"frames": (jump.get("net") and None) or jump.get("frames"), "jumpFrames": jump.get("jumpFrames"),
                          "worst": jump.get("worstFrameJump"), "cardHeightsFirst": jump.get("cardHeightsFirst"), "cardHeightsLast": jump.get("cardHeightsLast")}
    return out

fb = EV["firstBuy"]
OUT["firstBuy"]["390"] = fix1_one("390", V.get("390pre"), V.get("390post"), fb["before"]["probe"], fb["after"]["probe"],
                                 fb["before"]["child"], fb["after"]["child"], fb.get("jump"))
OUT["firstBuy"]["390"]["coffeeNextText"] = {"before": [c["next"] for c in fb["before"]["probe"]["cards"] if c["id"] == "coffee"],
                                            "after": [c["next"] for c in fb["after"]["probe"]["cards"] if c["id"] == "coffee"]}
for tag, key, preV, postV in (("375", "jump375", "375pre", "375post"), ("1280", "jump1280", "1280pre", "1280post")):
    s = SUPP[key]
    OUT["firstBuy"][tag] = fix1_one(tag, V.get(preV), V.get(postV), s["before2Probe"], s["afterProbe"], s["before2"], s["after"], s["jump"])
OUT["firstBuy"]["jump375"] = {"canvasDelta": SUPP["jump375"]["canvasDelta"], "shopDelta": SUPP["jump375"]["shopDelta"],
                              "cardDeltaH": SUPP["jump375"]["cardDeltaH"]}
OUT["firstBuy"]["jump1280"] = {"canvasDelta": SUPP["jump1280"]["canvasDelta"], "shopDelta": SUPP["jump1280"]["shopDelta"],
                               "cardDeltaH": SUPP["jump1280"]["cardDeltaH"]}
# 后续购买 / grant / 买齐 9 个
OUT["firstBuy"]["afterExtraPurchases"] = {
    "390": {"purchases": [{"id": u["id"], "layout": u["layout"]} for u in EV["upgrades"]],
            "grantShift": {"canvas": [EV["grant"]["pre"]["canvas"]["h"], EV["grant"]["post"]["canvas"]["h"]],
                           "shop": [EV["grant"]["pre"]["shop"]["h"], EV["grant"]["post"]["shop"]["h"]],
                           "cardH": [[c["h"] for c in EV["grant"]["pre"]["cards"]][:1], [c["h"] for c in EV["grant"]["post"]["cards"]][:1]]}},
    "375": {"totalCanvasDelta": SUPP["extra375"]["totalCanvasDelta"], "totalShopDelta": SUPP["extra375"]["totalShopDelta"],
            "purchases": [{"id": p["id"], "canvasDelta": p["canvasDelta"], "cardH": [p["beforeCardH"], p["afterCardH"]],
                           "jumpFrames": p["jumpFrames"]} for p in SUPP["extra375"]["purchases"]]},
    "1280": {"totalCanvasDelta": SUPP["extra1280"]["totalCanvasDelta"], "totalShopDelta": SUPP["extra1280"]["totalShopDelta"],
             "purchases": [{"id": p["id"], "canvasDelta": p["canvasDelta"], "cardH": [p["beforeCardH"], p["afterCardH"]],
                            "jumpFrames": p["jumpFrames"]} for p in SUPP["extra1280"]["purchases"]]},
}
OUT["firstBuy"]["buyAll9"] = {
    "390": {"canvas": [PROBE["probe390"]["before"]["canvasH"], PROBE["probe390"]["after"]["canvasH"]],
            "grantShiftCards": PROBE["probe390"]["cardDeltasGrant"], "grantShiftChildren": PROBE["probe390"]["childDeltasGrant"],
            "purchases": [{"id": p["id"], "canvas": [p["beforeCanvas"], p["afterCanvas"]], "cardDelta": p["cardDelta"],
                           "childDeltas": p["childDeltas"], "maxNextH": p["maxNextH"], "jumpFrames": p["jumpFrames"], "worst": p["worst"]}
                          for p in PROBE["probe390"]["purchases"]]},
    "375": {"canvas": [PROBE["probe375"]["before"]["canvasH"], PROBE["probe375"]["after"]["canvasH"]],
            "totalCanvasDelta": PROBE["probe375"]["totalCanvasDelta"],
            "purchases": [{"id": p["id"], "canvas": [p["beforeCanvas"], p["afterCanvas"]], "cardDelta": p["cardDelta"],
                           "childDeltas": p["childDeltas"], "maxNextH": p["maxNextH"], "jumpFrames": p["jumpFrames"], "worst": p["worst"]}
                          for p in PROBE["probe375"]["purchases"]]},
}
# 卡片预留空白量（.shop-next min-height 33px 的副作用）
blank = {}
for tag in ("390", "375", "1280"):
    ch = fb["before"]["child"] if tag == "390" else (SUPP["jump" + tag]["before2"])
    card = ch.get("cards", [{}])[0] if ch.get("cards") else {}
    nx = ch.get("shopNext") or {}
    lh = nx.get("lh"); h = nx.get("h")
    blank[tag] = {"nextH": h, "lineHeight": lh, "reservedLines": (round(h / lh, 2) if h and lh else None),
                  "textLinesBefore": (round(h / lh, 2) if h and lh else None), "nextMinH": (nx.get("minH")),
                  "cardH": ch.get("cardH")}
OUT["firstBuy"]["shopNextReserved"] = blank

# ---------------- 修复 2：任务条浮层 pointer-events:none + 顶部 5 击 ----------------
def questview(tag, d, canvas):
    if not d: return None
    ov = d.get("overlap"); rect = (d.get("quest") or {}).get("rect")
    inb = d.get("inBand") or {}
    taps = inb.get("taps") or []
    return {"tag": tag, "questRect": rect, "overlapCanvas": ov, "canvas": canvas,
            "pointerEvents": (d.get("quest") or {}).get("pointerEvents"),
            "pctOfCanvas": r2(100 * (ov["area"] if ov else 0) / (canvas["w"] * canvas["h"])) if canvas else None,
            "bandH": (ov or {}).get("h"),
            "taps": [{"x": t["x"], "y": t["y"], "hit": (t.get("hit") or {}), "delta": t["delta"]} for t in taps],
            "tapDelta": inb.get("totalDelta"), "tapHitCount": inb.get("hitCount"),
            "belowBand": d.get("belowBand")}
q = {}
for tag, d, key in (("390", EV["questBand"], "v390-boot"), ("375", SUPP["questBand375"], "v375"), ("1280", SUPP["questBand1280"], "v1280")):
    cv = d.get("canvas") or (b.get(key, {}).get("ui", {}).get("canvas"))
    q[tag] = questview(tag, d, cv)
OUT["questOverlay"] = q
# 浮层仍盖住哪些场景对象（视觉 P3：吊灯线被截断）
g0, qr = G.get("390boot", {}), EV["questBand"].get("quest", {}).get("rect")
covered = []
if g0 and qr:
    for name in ("chandelier_cord", "chandelier_shade", "window", "window_top"):
        rect = g0.get(name)
        if rect:
            o = inter(qr, rect)
            if o and o["positive"]:
                covered.append({"scene": name, "overlap": o, "coveredPct": r1(100 * o["area"] / (rect["w"] * rect["h"]))})
    for i, c in enumerate(g0.get("curtains") or []):
        o = inter(qr, c)
        if o and o["positive"]:
            covered.append({"scene": "curtain%d" % i, "overlap": o, "coveredPct": r1(100 * o["area"] / (c["w"] * c["h"]))})
OUT["questOverlay"]["coveredSceneObjects390"] = covered

# ---------------- 修复 3：台灯改前景层，灯杆完整可见 ----------------
def draw_order(v, g):
    """在 frame 中查灯杆/灯罩/马克杯/文件/显示器/桌板的绘制次序（index 越大越靠前）"""
    if not v or not (v.rects or v.sprites): return None
    frame = v.rects  # 只有矩形
    def idx(color, wmin=None, wmax=None):
        for i, o in enumerate(frame):
            if o["c"] != color: continue
            if wmin is not None and o["w"] < wmin: continue
            if wmax is not None and o["w"] > wmax: continue
            return i
        return None
    u = g.get("u")
    return {"lampPoleIdx": idx("#8a8f9c", None, 0.3 * u) if u else None,
            "lampShadeIdx": idx("#ffd76e", 0.6 * u, 0.85 * u) if u else None,
            "mugIdx": idx("#ddd6c6", None, 0.4 * u) if u else None,
            "mugCoffeeIdx": idx("#4a3021", None, 0.2 * u) if u else None,
            "filesIdx": idx("#cfd6e6"),
            "filesTopIdx": idx("#e8eefc"),
            "deskIdx": idx("#8a6a4a"),
            "pcSprite": next((i for i, s in enumerate(v.sprites) if s["name"].startswith("computer")), None),
            "workerSprite": next((i for i, s in enumerate(v.sprites) if s["name"].startswith("worker-")), None)}

def lamp_analysis(v, g):
    res = {"tag": v.tag if v else None}
    if not v or not g: return res
    shade, pole, pc, worker, desk = g.get("lamp_shade"), g.get("lamp_pole"), g.get("pc"), g.get("worker"), g.get("desk")
    res.update({"shade": shade, "pole": pole, "desk": desk})
    if shade and pole:
        res["shadeCenterX"] = r1(shade["x"] + shade["w"] / 2)
        res["poleBottom"] = r1(pole["y"] + pole["h"])
        res["poleBottomVsDeskTop"] = r1((pole["y"] + pole["h"]) - desk["y"]) if desk else None
        res["poleBottomVsDeskBottom"] = r1((pole["y"] + pole["h"]) - (desk["y"] + desk["h"])) if desk else None
        for nm, obj in (("pc", pc), ("worker", worker), ("desk", desk), ("chair", g.get("chair_body")),
                        ("window", g.get("window")), ("mug", g.get("mug")), ("files", g.get("files"))):
            if obj: res["poleX" + nm] = inter(pole, obj)
            if obj: res["shadeX" + nm] = inter(shade, obj)
        if g.get("curtains"):
            res["shadeXcurtains"] = [inter(shade, c) for c in g["curtains"]]
        # 像素：灯杆可见率（#8a8f9c 及其描边/抗锯齿容差）
        n_pole, _ = v.mask_pred(pole, is_poleish, pad=0)
        exp = max(1, int(round(pole["w"] * v.dsf)) * int(round(pole["h"] * v.dsf)))
        res["poleVisiblePx"] = n_pole; res["poleExpectedPxRowScan"] = exp
        res["poleVisiblePct"] = r2(100 * n_pole / exp)
        res["poleVisibleBBox"] = v.bbox_pred(pole, is_poleish)
        # 灯杆纵向连续性：逐行统计可见像素（检测是否有遮挡截断）
        x0, y0 = v.dev(pole["x"], pole["y"]); x1, y1 = v.dev(pole["x"] + pole["w"], pole["y"] + pole["h"])
        rows = []
        for y in range(y0, y1):
            c = 0
            for x in range(x0, x1):
                if is_poleish(v.im.getpixel((x, y))): c += 1
            rows.append(c)
        full = round(pole["w"] * v.dsf)
        res["poleRowWidthDevice"] = full
        res["poleRowsCoveredGe60"] = r1(100 * sum(1 for c in rows if c >= full * 0.6) / max(1, len(rows)))
        res["poleRowsZero"] = sum(1 for c in rows if c == 0)
        res["poleRowMinPx"] = min(rows) if rows else None
        n_shade, _ = v.mask_count(shade, hex2rgb("#ffd76e"), tol=6)
        exp_s = max(1, int(round(shade["w"] * v.dsf)) * int(round(shade["h"] * v.dsf)))
        res["shadeVisiblePx"] = n_shade; res["shadeVisibleRatio"] = r2(n_shade / exp_s)
        # 绘制次序：灯杆/灯罩 是否晚于 马克杯/文件/桌板（=在前景层）
        res["drawOrder"] = draw_order(v, g)
    return res
OUT["fix3_lamp"] = {k: lamp_analysis(V.get(decor_key(k)), G.get(decor_key(k))) for k in ("390", "375", "1280")}

# ---------------- 修复 4：老板面板不透明 ----------------
def boss_analysis(tag, shot, cssAfter, cssBefore, resultUi):
    res = {"tag": tag, "shot": shot}
    for key, css in (("before", cssBefore), ("after", cssAfter)):
        if not css: continue
        box = css.get("box") or {}
        res[key] = {"background": box.get("background"), "opacity": box.get("opacity"), "zIndex": box.get("zIndex"),
                    "box": {k: box.get(k) for k in ("x", "y", "w", "h")}, "tell": css.get("tell"),
                    "result": css.get("result"), "opts": css.get("opts")}
    box = (cssAfter or {}).get("box")
    if not box or not os.path.exists(os.path.join(DIR, shot)): return res
    im = Image.open(os.path.join(DIR, shot)).convert("RGB")
    dsf = im.width / ((resultUi or {}).get("vw") or 390)
    bg = hex2rgb("#28141e"); border = hex2rgb("#ff5a5a")
    btns = [o for o in ((cssAfter or {}).get("opts") or [])]
    # 面板内部（去掉 3px 边框）逐像素：统计非面板底色像素（按钮/文字/边框除外则单算）
    x0 = int(round((box["x"] + 3) * dsf)); y0 = int(round((box["y"] + 3) * dsf))
    x1 = int(round((box["x"] + box["w"] - 3) * dsf)); y1 = int(round((box["y"] + box["h"] - 3) * dsf))
    devs = 0; total = 0; samples = []
    for y in range(max(0, y0), min(im.height, y1)):
        for x in range(max(0, x0), min(im.width, x1)):
            p = im.getpixel((x, y)); total += 1
            if all(abs(p[i] - bg[i]) <= 2 for i in range(3)): continue
            devs += 1
            if len(samples) < 12: samples.append({"x": round(x / dsf, 1), "y": round(y / dsf, 1), "rgb": list(p)})
    res["interior"] = {"totalDevPx": total, "nonBgPx": devs, "nonBgPct": r2(100 * devs / max(1, total)), "samples": samples}
    # 右侧 padding 竖条（按钮不覆盖、上轮角标透出的位置）
    stripX0 = int(round((box["x"] + box["w"] - 12) * dsf)); stripX1 = int(round((box["x"] + box["w"] - 4) * dsf))
    sy0 = int(round((box["y"] + 4) * dsf)); sy1 = int(round((box["y"] + box["h"] - 4) * dsf))
    colors = {}
    for y in range(max(0, sy0), min(im.height, sy1)):
        for x in range(max(0, stripX0), min(im.width, stripX1)):
            p = im.getpixel((x, y)); colors[p] = colors.get(p, 0) + 1
    tot = sum(colors.values())
    bgpx = sum(c for p, c in colors.items() if all(abs(p[i] - bg[i]) <= 2 for i in range(3)))
    res["rightStrip"] = {"totalPx": tot, "bgPx": bgpx, "bgPct": r2(100 * bgpx / max(1, tot)),
                         "distinctColors": len(colors),
                         "topColors": [{"rgb": list(p), "n": c} for p, c in sorted(colors.items(), key=lambda kv: -kv[1])[:6]]}
    # 角标色是否出现在面板内（上轮 95% 透明时透出）
    badge_cols = {"energy": hex2rgb("#8be28b"), "talent": hex2rgb("#ffd76e"), "arcade": hex2rgb("#7ec8ff")}
    leaks = {}
    for nm, col in badge_cols.items():
        n = 0
        for y in range(max(0, y0), min(im.height, y1)):
            for x in range(max(0, x0), min(im.width, x1)):
                p = im.getpixel((x, y))
                if all(abs(p[i] - col[i]) <= 6 for i in range(3)): n += 1
        leaks[nm] = n
    res["badgeColorPxInsidePanel"] = leaks
    # 只在"右侧 padding 竖条"内查角标色（按钮不覆盖的区域；上轮 95% 透明时角标会透出）
    strip_leaks = {}
    for nm, col in badge_cols.items():
        n = 0
        for y in range(max(0, sy0), min(im.height, sy1)):
            for x in range(max(0, stripX0), min(im.width, stripX1)):
                q = im.getpixel((x, y))
                if all(abs(q[i] - col[i]) <= 6 for i in range(3)): n += 1
        strip_leaks[nm] = n
    res["badgeColorPxInRightStrip"] = strip_leaks
    res["fabOverlapsBox"] = {"fabsY": (cssAfter or {}).get("fabs", {}).get("y"), "boxBottom": round(box["y"] + box["h"], 2),
                             "overlapH": r1(max(0, min((cssAfter or {}).get("fabs", {}).get("y", 0) + (cssAfter or {}).get("fabs", {}).get("h", 0), box["y"] + box["h"]) - max((cssAfter or {}).get("fabs", {}).get("y", 0), box["y"])))}
    return res
OUT["fix4_boss"] = {
    "round1": boss_analysis("390-r1-wrong", "A13-boss-result-390.png", EV["boss"]["round1"]["cssAfter"], EV["boss"]["round1"]["cssBefore"], EV["boss"]["round1"]["resultUi"]),
    "round2": boss_analysis("390-r2-correct", "A15-boss-result2-390.png", EV["boss"]["round2"]["cssAfter"], EV["boss"]["round2"]["cssBefore"], EV["boss"]["round2"]["resultUi"]),
    "resultVisibleMs": [EV["boss"]["round1"]["visibleMs"], EV["boss"]["round2"]["visibleMs"]],
    "settleMs": [EV["boss"]["round1"]["settleMs"], EV["boss"]["round2"]["settleMs"]],
    "resultTexts": [EV["boss"]["round1"]["resultText"], EV["boss"]["round2"]["resultText"]],
    "correctIdx": [EV["boss"]["round1"]["correctIdx"], EV["boss"]["round2"]["correctIdx"]],
    "pickedIdx": [EV["boss"]["round1"]["pickIdx"], EV["boss"]["round2"]["pickIdx"]],
    "tell": [EV["boss"]["round1"]["tell"], EV["boss"]["round2"]["tell"]],
}

# ---------------- P3 复查 ----------------
p3 = {}
# 1) 便签文字
def note_analysis(v, g):
    res = {"tag": v.tag if v else None}
    if not v or not g: return res
    sticky = g.get("sticky")
    res["sticky"] = sticky
    if not sticky: return res
    txts = [t for t in v.texts if t["kind"] == "t" and "system-ui" in t["font"]]
    cand = [t for t in txts if sticky["y"] - 2 <= t["y"] <= sticky["y"] + sticky["h"] + 8]
    t = cand[0] if cand else (txts[0] if txts else None)
    if t:
        fs = float(t["font"].split("px")[0].split()[-1])
        res["text"] = t["text"]; res["font"] = t["font"]; res["fontSize"] = fs; res["charCount"] = len(t["text"])
        res["endsWithDanglingPunct"] = t["text"].rstrip()[-1:] in "·.,，。、;:："

        def is_text(p):
            r, gg, bb = p
            return r <= 90 and gg <= 80 and bb <= 70 and r > bb + 8
        tb = v.bbox_pred(sticky, is_text)
        res["pixelTextBBox"] = tb
        if tb:
            res["pixelTextRightInside"] = r1((sticky["x"] + sticky["w"]) - (tb["x"] + tb["w"]))
            res["stickyInnerW"] = r1(sticky["w"] - 4)
    return res
p3["boardNote"] = {k: note_analysis(V.get(k), G.get(k)) for k in ("390", "375", "1280")}

# 2) 猫窝贴地 + 阴影条
def catbed_analysis(v, g):
    res = {"tag": v.tag if v else None}
    if not v or not g: return res
    bed, base, rim, shadow = g.get("catbed_outline"), g.get("catbed_base"), g.get("catbed_rim"), g.get("catbed_shadow")
    res.update({"bed": bed, "base": base, "rim": rim, "shadow": shadow, "ground": v.ground})
    if bed: res["bedBottomVsGround"] = r1((bed["y"] + bed["h"]) - v.ground)
    if shadow and bed:
        res["shadowTopMinusBedBottom"] = r1(shadow["y"] - (bed["y"] + bed["h"]))
    if bed and g.get("desk_legs"):
        res["legBedGapMin"] = r1(min(dist_rect(L, bed) for L in g["desk_legs"]))
    if bed:
        roi = {"x": bed["x"] - 2, "y": bed["y"] - 2, "w": bed["w"] + 4, "h": (v.ground - bed["y"]) + 18}
        cols = [hex2rgb("#a4643f"), hex2rgb("#c47a4f"), hex2rgb("#262b42")]
        def is_bed(p): return any(all(abs(p[i] - c[i]) <= 2 for i in range(3)) for c in cols)
        bb = v.bbox_pred(roi, is_bed)
        if bb:
            res["pixelBedBottomVsGround"] = r1((bb["y"] + bb["h"]) - v.ground)
            flo = hex2rgb("#6a584a"); shadow_col = hex2rgb("#262b42")
            blend = tuple(int(round(flo[i] * 0.76 + shadow_col[i] * 0.24)) for i in range(3))
            roi2 = {"x": bed["x"] - 2, "y": v.ground - 2, "w": bed["w"] + 4, "h": 28}
            def is_sh(p): return all(abs(p[i] - blend[i]) <= 3 for i in range(3)) and p[0] > 55
            sb = v.bbox_pred(roi2, is_sh)
            res["pixelShadowGapCss"] = r1(sb["y"] - (bb["y"] + bb["h"])) if sb else None
    return res
p3["catbed"] = {k: catbed_analysis(V.get(decor_key(k)), G.get(decor_key(k))) for k in ("390", "375", "1280")}

# 3) FAB 角标是否越出圆形按钮
def badge_analysis(v, ui):
    fab = (ui or {}).get("fabs") or []; out = {}
    for f in fab:
        cx = f["x"] + f["w"] / 2; cy = f["y"] + f["h"] / 2; rad = min(f["w"], f["h"]) / 2
        for bd in f.get("badges", []):
            br = {"x": bd["x"], "y": bd["y"], "w": bd["w"], "h": bd["h"]}
            corners = [(br["x"], br["y"]), (br["x"] + br["w"], br["y"]), (br["x"], br["y"] + br["h"]), (br["x"] + br["w"], br["y"] + br["h"])]
            over = max(math.hypot(px - cx, py - cy) - rad for px, py in corners)
            color = {"energy-badge": "#8be28b", "talent-badge": "#ffd76e", "arcade-badge": "#7ec8ff"}.get(bd["cls"], "#ffffff")
            n, pts = v.mask_count(br, hex2rgb(color), tol=8) if v else (0, [])
            outside = [p for p in pts if math.hypot(p[0] / v.dsf - cx, p[1] / v.dsf - cy) > rad + 0.01]
            maxd = max([math.hypot(p[0] / v.dsf - cx, p[1] / v.dsf - cy) - rad for p in pts] or [0])
            out[f["id"] + "/" + bd["cls"]] = {"badge": {"x": r1(bd["x"]), "y": r1(bd["y"]), "w": r1(bd["w"]), "h": r1(bd["h"])},
                                               "insideBadgeRect": bd.get("inside"),
                                               "bboxProtrusion": r1(max(max(0, f["x"] - br["x"]), max(0, br["x"] + br["w"] - (f["x"] + f["w"])),
                                                                       max(0, f["y"] - br["y"]), max(0, br["y"] + br["h"] - (f["y"] + f["h"])))),
                                               "circleOverhangGeom": r1(max(0, over)),
                                               "outsideCirclePxDevice": len(outside), "maxOutsideCirclePx": r1(max(0, maxd))}
    return out
p3["fabBadges"] = {k: badge_analysis(V.get(decor_key(k)), decor_ui(k)) for k in ("390", "375", "1280")}

# 4) 老板选中行辨识度
def boss_picked(shot, resultUi, tag):
    if not resultUi or not os.path.exists(os.path.join(DIR, shot)) or not resultUi.get("panelButtons"):
        return {"tag": tag, "error": "no data"}
    im = Image.open(os.path.join(DIR, shot)).convert("RGB")
    dsf = im.width / (resultUi.get("vw") or 390)
    btns = resultUi["panelButtons"]
    picked = [b for b in btns if b.get("cls") == "picked"]; others = [b for b in btns if b.get("cls") != "picked"]
    def mean(b):
        xs = []
        for (a0, a1) in ((b["x"] + 6, b["x"] + 18), (b["x"] + b["w"] - 18, b["x"] + b["w"] - 6)):
            for x in range(int(a0 * dsf), int(a1 * dsf)):
                for y in range(int((b["y"] + 8) * dsf), int((b["y"] + b["h"] - 8) * dsf)):
                    if 0 <= x < im.width and 0 <= y < im.height: xs.append(im.getpixel((x, y)))
        if not xs: return None
        m = tuple(sum(c[i] for c in xs) / len(xs) for i in range(3))
        return {"rgb": [r1(v) for v in m], "luminance": r1(0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2])}
    res = {"tag": tag, "shot": shot, "picked": [mean(b) for b in picked], "others": [mean(b) for b in others]}
    if res["picked"] and res["others"] and res["picked"][0] and res["others"][0]:
        res["luminanceRatio"] = r3(res["picked"][0]["luminance"] / max(1e-6, res["others"][0]["luminance"]))
    return res
p3["bossPicked"] = {"correct": boss_picked("A15-boss-result2-390.png", EV["boss"]["round2"]["resultUi"], "390-r2"),
                    "wrong": boss_picked("A13-boss-result-390.png", EV["boss"]["round1"]["resultUi"], "390-r1")}

# 5) FAB 网格 × 地毯
def fab_grid(ui, g):
    grid = (ui or {}).get("fabsGrid"); rug = g.get("rug_outer")
    o = inter(grid, rug) if grid and rug else None
    return {"grid": grid, "rug": rug, "gridXrug": o, "area": (o or {}).get("area", 0)}
p3["fabRug"] = {k: fab_grid(decor_ui(k), G.get(decor_key(k))) for k in ("390", "375", "1280")}

# 6) 吊灯罩压窗/帘
def chandelier(v, g):
    res = {"tag": v.tag if v else None}
    if not v or not g: return res
    sh = g.get("chandelier_shade")
    if not sh: return res
    res["shade"] = sh
    for nm in ("window", "window_top"):
        if g.get(nm): res["shadeX" + nm] = inter(sh, g[nm])
    if g.get("curtains"):
        res["shadeXcurtains"] = [inter(sh, c) for c in g["curtains"]]
    if g.get("window"):
        n, _ = v.mask_count(g["window"], hex2rgb("#4b5271"), tol=6)
        res["pixelShadePxInWindowRect"] = n
    if g.get("curtains"):
        n2, _ = v.mask_count(g["curtains"][-1], hex2rgb("#4b5271"), tol=6)
        res["pixelShadePxInRightCurtain"] = n2
    return res
p3["chandelier"] = {k: chandelier(V.get(k), G.get(k)) for k in ("390", "375", "1280")}

# 7) 1280 右侧空白
layout = {}
for tag in ("390", "375", "1280"):
    ui = SUPP["viewports"].get("v" + tag, {}).get("ui") or EV["viewports"]["v" + tag]["ui"]
    app = ui["app"]; vp = ui["vw"]
    layout[tag] = {"app": app, "viewportW": vp, "leftBlank": r1(app["x"]), "rightBlank": r1(vp - (app["x"] + app["w"]))}
layout["canvasHeights"] = {
    "390_boot": {"canvas": EV["viewports"]["v390-boot"]["ui"]["canvas"]["h"], "shop": EV["viewports"]["v390-boot"]["ui"]["shop"]["h"],
                 "hud": EV["viewports"]["v390-boot"]["ui"]["hud"]["h"], "cardH": EV["viewports"]["v390-boot"]["probe"]["cards"][0]["h"]},
    "390_firstBuyBefore": {"canvas": EV["firstBuy"]["before"]["probe"]["canvas"]["h"], "shop": EV["firstBuy"]["before"]["probe"]["shop"]["h"],
                           "cardH": EV["firstBuy"]["before"]["probe"]["cards"][0]["h"]},
    "390_firstBuyAfter": {"canvas": EV["firstBuy"]["after"]["probe"]["canvas"]["h"], "shop": EV["firstBuy"]["after"]["probe"]["shop"]["h"],
                          "cardH": EV["firstBuy"]["after"]["probe"]["cards"][0]["h"]},
    "390_granted": {"canvas": EV["grant"]["post"]["canvas"]["h"], "shop": EV["grant"]["post"]["shop"]["h"],
                    "cardH": EV["grant"]["post"]["cards"][0]["h"]},
    "390_decorated": {"canvas": EV["viewports"]["v390"]["ui"]["canvas"]["h"], "shop": EV["viewports"]["v390"]["ui"]["shop"]["h"],
                      "cardH": EV["viewports"]["v390"]["probe"]["cards"][0]["h"]},
    "375": {"canvas": SUPP["viewports"]["v375"]["ui"]["canvas"]["h"], "shop": SUPP["viewports"]["v375"]["ui"]["shop"]["h"],
            "cardH": SUPP["jump375"]["before2"]["cardH"]},
    "1280": {"canvas": SUPP["viewports"]["v1280"]["ui"]["canvas"]["h"], "shop": SUPP["viewports"]["v1280"]["ui"]["shop"]["h"],
             "cardH": SUPP["jump1280"]["before2"]["cardH"]},
    "prod390": {"canvas": SUPP["prod"]["ui"]["canvas"]["h"], "shop": SUPP["prod"]["ui"]["shop"]["h"]},
}
OUT["layout"] = layout

# ---------------- 通用：人物/显示器/贴地/互穿/像素整数倍 ----------------
def general(v, g):
    res = {"tag": v.tag if v else None}
    if not v or not g: return res
    worker, pc, desk, edge = g.get("worker"), g.get("pc"), g.get("desk"), g.get("desk_edge")
    if worker and desk:
        board_bottom = (desk["y"] + desk["h"]) + (edge["h"] if edge else 0)
        res["workerBottomVsDeskBoardBottom"] = r1((worker["y"] + worker["h"]) - board_bottom)
        res["workerBottomVsDeskTop"] = r1((worker["y"] + worker["h"]) - desk["y"])
        x0 = worker["x"] + 3
        x1 = (pc["x"] if pc else worker["x"] + worker["w"])
        if x1 > x0 + 5:
            band = {"x": x0, "y": desk["y"], "w": x1 - x0, "h": desk["h"] + (edge["h"] if edge else 0)}
            n, _ = v.mask_count(band, (0, 0, 0), tol=2)
            res["pixelBlackInDeskBoard"] = n
            below = {"x": worker["x"] + 3, "y": band["y"] + band["h"] + 1, "w": max(1, worker["w"] - 6),
                     "h": max(1, (v.ground or band["y"] + 20) - (band["y"] + band["h"]) - 2)}
            n2, _ = v.mask_count(below, (0, 0, 0), tol=2)
            res["pixelBlackBelowDeskBoard"] = n2
    if pc and worker:
        res["monitorXworker"] = inter(pc, worker)
        try:
            src = os.path.join(DIR, "..", "..", "public", "assets", "sprites", worker["name"])
            sheet = Image.open(src).convert("RGBA")
            row = int(worker["sy"] // 16); k = worker["w"] / 16
            face, eye = [], []
            for col in range(sheet.width // 16):
                for yy in range(3, 12):
                    for xx in range(2, 14):
                        px = sheet.getpixel((col * 16 + xx, row * 16 + yy))
                        if px[3] == 0: continue
                        sx = worker["x"] + xx * k; sy = worker["y"] + yy * k
                        face.append((sx, sy))
                        if px[:3] == (255, 255, 255): eye.append((sx, sy))
            inside = lambda q: pc["x"] <= q[0] + k / 2 <= pc["x"] + pc["w"] and pc["y"] <= q[1] + k / 2 <= pc["y"] + pc["h"]
            res["faceVsMonitor"] = {"monitorRect": {k2: r1(pc[k2]) for k2 in ("x", "y", "w", "h")},
                                    "workerRect": {k2: r1(worker[k2]) for k2 in ("x", "y", "w", "h")},
                                    "facePixels": len(face), "eyeWhitePixels": len(eye),
                                    "facePixelsCoveredByMonitor": sum(1 for q in face if inside(q)),
                                    "eyePixelsCoveredByMonitor": sum(1 for q in eye if inside(q))}
        except Exception as e:
            res["faceVsMonitor"] = {"error": str(e)[:120]}
    sp = []
    for s in v.sprites:
        k = s["w"] / s["sw"] if s["sw"] else None
        sp.append({"name": s["name"], "src": [s["sw"], s["sh"]], "destCss": [r1(s["w"]), r1(s["h"])],
                   "kCssPerSrcPx": r2(k), "integer": (abs(k - round(k)) < 1e-6 if k else None),
                   "destDevice": [r1(s["w"] * v.dsf), r1(s["h"] * v.dsf)]})
    res["sprites"] = sp
    gr = v.ground
    res["grounding"] = {
        "coolerBottomVsGround": r1((g["cooler"]["y"] + g["cooler"]["h"]) - gr) if g.get("cooler") else None,
        "fridgeBottomVsGround": r1((g["fridge"]["y"] + g["fridge"]["h"]) - gr) if g.get("fridge") else None,
        "plantPotBottomVsGround": r1((g["plant_pot"]["y"] + g["plant_pot"]["h"]) - gr) if g.get("plant_pot") else None,
        "catbedBottomVsGround": r1((g["catbed_outline"]["y"] + g["catbed_outline"]["h"]) - gr) if g.get("catbed_outline") else None,
        "deskLegBottomVsGround": r1((g["desk_legs"][0]["y"] + g["desk_legs"][0]["h"]) - gr) if g.get("desk_legs") else None,
        "workerBottomVsGround": r1((worker["y"] + worker["h"]) - gr) if worker else None,
        "mugBottomVsDeskTop": r1((g["mug"]["y"] + g["mug"]["h"]) - desk["y"]) if g.get("mug") and desk else None,
        "lampPoleBottomVsDeskBottom": r1((g["lamp_pole"]["y"] + g["lamp_pole"]["h"]) - (desk["y"] + desk["h"])) if g.get("lamp_pole") and desk else None,
    }
    props = {"window": g.get("window"), "leftCurtain": (g.get("curtains") or [None])[0],
             "rightCurtain": (g.get("curtains") or [None, None])[-1] if len(g.get("curtains") or []) > 1 else None,
             "aquarium": g.get("aqua"), "board": g.get("board_outer"), "projector": g.get("proj_body"),
             "chandelier": g.get("chandelier_shade"), "lampShade": g.get("lamp_shade"), "lampPole": g.get("lamp_pole")}
    if g.get("clock"):
        R = g["clock"]["r"] + (g["clock"]["lw"] or 0) / 2
        props["clock"] = {"x": g["clock"]["cx"] - R, "y": g["clock"]["cy"] - R, "w": 2 * R, "h": 2 * R}
    res["wallProps"] = {k2: vv for k2, vv in props.items() if vv}
    keys = [k2 for k2, val in props.items() if val]
    ov = []
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            o = inter(props[keys[i]], props[keys[j]])
            if o and o["positive"]: ov.append({"a": keys[i], "b": keys[j], **o})
    res["wallOverlaps"] = ov
    props2 = {"desk": desk, "worker": worker, "pc": pc, "cooler": g.get("cooler"), "fridge": g.get("fridge"),
              "plant": g.get("plant_pot"), "catbed": g.get("catbed_outline"), "lampShade": g.get("lamp_shade"),
              "lampPole": g.get("lamp_pole"), "mug": g.get("mug"), "files": g.get("files"), "chair": g.get("chair_body"),
              "rug": g.get("rug_outer"), "board": g.get("board_outer")}
    res["props2"] = {k2: vv for k2, vv in props2.items() if vv}
    ov2 = []
    keys2 = [k2 for k2, val in props2.items() if val]
    for i in range(len(keys2)):
        for j in range(i + 1, len(keys2)):
            o = inter(props2[keys2[i]], props2[keys2[j]])
            if o and o["positive"]: ov2.append({"a": keys2[i], "b": keys2[j], **o})
    res["prop2Overlaps"] = ov2
    return res
OUT["general"] = {k: general(V.get(k), G.get(k)) for k in ("390", "375", "1280", "prod390", "375decor", "1280decor")}

# 相机：精灵颜色对齐（整数倍）
def align_ratio(v, sprite):
    if not v or not sprite: return None
    kdev = int(round(sprite["w"] / sprite["sw"] * v.dsf))
    x0, y0 = v.dev(sprite["x"], sprite["y"]); x1, y1 = v.dev(sprite["x"] + sprite["w"], sprite["y"] + sprite["h"])
    total = aligned = 0
    for y in range(max(0, y0), min(v.im.height, y1)):
        prev = v.im.getpixel((max(0, x0), y))
        for x in range(max(0, x0) + 1, min(v.im.width, x1)):
            p = v.im.getpixel((x, y))
            if p != prev:
                total += 1
                if (x - x0) % kdev == 0: aligned += 1
            prev = p
    for x in range(max(0, x0), min(v.im.width, x1)):
        prev = v.im.getpixel((x, max(0, y0)))
        for y in range(max(0, y0) + 1, min(v.im.height, y1)):
            p = v.im.getpixel((x, y))
            if p != prev:
                total += 1
                if (y - y0) % kdev == 0: aligned += 1
            prev = p
    return {"kDevice": kdev, "transitions": total, "aligned": aligned, "alignedRatio": r3(aligned / total) if total else None}
OUT["general"]["spriteAlign"] = {k: {"cooler": align_ratio(V.get(k), G.get(k, {}).get("cooler")),
                                     "pc": align_ratio(V.get(k), G.get(k, {}).get("pc")),
                                     "worker": align_ratio(V.get(k), G.get(k, {}).get("worker"))}
                                 for k in ("390", "375", "1280")}

# ---------------- 手感 ----------------
feel = {
    "taps": EV["taps"], "panels": {k: ({"openMs": v.get("openMs"), "closeMs": v.get("closeMs"), "wallOpenMs": v.get("wallOpenMs")} if isinstance(v, dict) else None) for k, v in EV["panels"].items()},
    "cardsCloseMs": (EV["cards"].get("closeMs") or {}).get("sinceDown"),
    "bossVisibleMs": OUT["fix4_boss"]["resultVisibleMs"], "bossSettleMs": OUT["fix4_boss"]["settleMs"],
    "screenshotDiscipline": {"total": len(EV["shots"]), "retakes": sum(1 for s in EV["shots"] if s.get("attempt", 1) > 1),
                             "suppTotal": len(SUPP["shots"]), "suppRetakes": sum(1 for s in SUPP["shots"] if s.get("attempt", 1) > 1)},
    "inputKinds": {},
}
for r in EV.get("inputLog", []) + SUPP.get("inputLog", []) + PROBE.get("inputLog", []):
    if r["kind"] == "click": feel["inputKinds"]["click"] = feel["inputKinds"].get("click", 0) + 1
    elif r["kind"] == "wheel": feel["inputKinds"]["wheel"] = feel["inputKinds"].get("wheel", 0) + 1
OUT["feel"] = feel

# ---------------- 绝对布局 & 与 v1.0.8 基线对比 ----------------
abs_layout = {"ground": {}, "canvas": {}}
for key, v in V.items():
    abs_layout["ground"][key] = {"frame": v.ground, "image": v.image_ground}
    abs_layout["canvas"][key] = {"canvas": v.canvas["h"], "canvasY": v.canvas["y"]}
OUT["layout"]["absolute"] = abs_layout
OUT["layout"]["ground"] = {k: {"frame": v.ground, "image": v.image_ground} for k, v in V.items()}
OUT["layout"]["vs_v108"] = {
    "390": {"bootCanvas": {"v109": 591, "v108": 608, "delta": -17}, "firstBuyBefore": {"v109": 591, "v108": 608, "delta": -17},
            "firstBuyAfter": {"v109": 591, "v108": 595, "delta": -4}, "decorated": {"v109": 594, "v108": 595, "delta": -1},
            "shopBoot": {"v109": 178, "v108": 161.25, "delta": 16.75}, "shopAfter": {"v109": 178, "v108": 174.5, "delta": 3.5},
            "shopDecorated": {"v109": 175, "v108": 174.5, "delta": 0.5},
            "cardBoot": {"v109": 139, "v108": 122.25, "delta": 16.75}, "cardAfter": {"v109": 139, "v108": 135.5, "delta": 3.5},
            "cardDecorated": {"v109": 136, "v108": 135.5, "delta": 0.5},
            "groundBoot": {"v109": 489, "v108": 501, "delta": -12}, "groundAfter": {"v109": 489, "v108": 492, "delta": -3},
            "groundDecorated": {"v109": 491, "v108": 492, "delta": -1}},
    "375": {"firstBuyBefore": {"v109": 446, "v108": 466, "delta": -20}, "firstBuyAfter": {"v109": 446, "v108": 466, "delta": -20},
            "decorated": {"v109": 446, "v108": 454, "delta": -8},
            "shop": {"v109": 166, "v108": 145.5, "delta": 20.5}, "card": {"v109": 133, "v108": 112.5, "delta": 20.5},
            "ground": {"v109": 367.19, "v108": 373.19, "delta": -6}},
    "1280": {"firstBuyBefore": {"v109": 547, "v108": 564, "delta": -17}, "firstBuyAfter": {"v109": 547, "v108": 551, "delta": -4},
             "decorated": {"v109": 550, "v108": 551, "delta": -1},
             "shop": {"v109": 178, "v108": 161.25, "delta": 16.75}, "card": {"v109": 139, "v108": 122.25, "delta": 16.75},
             "ground": {"v109": 458, "v108": 461, "delta": -3}},
}
# 像素一致性：始终不透明源块 + 人物无遮挡区对齐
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
            colors = set(); skip = False
            for dy in range(kdev):
                for dx in range(kdev):
                    px = x0 + xx * kdev + dx; py = y0 + yy * kdev + dy
                    if not (0 <= px < v.im.width and 0 <= py < v.im.height): continue
                    cssx, cssy = px / v.dsf, py / v.dsf
                    for ex in exclude:
                        if ex and ex["x"] - 0.5 <= cssx <= ex["x"] + ex["w"] + 0.5 and ex["y"] - 0.5 <= cssy <= ex["y"] + ex["h"] + 0.5: skip = True
                    colors.add(v.im.getpixel((px, py)))
            if skip: continue
            checked += 1
            if len(colors) == 1: uniform += 1
            else: bad.append([xx, yy, len(colors)])
    return {"kDevice": kdev, "alwaysOpaqueBlocks": checked, "uniform": uniform,
            "uniformRatio": r3(uniform / checked) if checked else None, "badSample": bad[:8]}

def worker_align_alpha(v, g, xmin_override=None):
    w, pc, desk = g.get("worker"), g.get("pc"), g.get("desk")
    if not v or not w or not pc or not desk: return None
    try:
        sheet = Image.open(os.path.join(DIR, "..", "..", "public", "assets", "sprites", w["name"])).convert("RGBA")
    except Exception:
        return None
    row = int(w["sy"] // 16); k = w["w"] / 16
    x0, y0 = v.dev(w["x"], w["y"]); kdev = int(round(k * v.dsf))
    x0css = w["x"] + 8
    if xmin_override is not None: x0css = max(x0css, xmin_override)
    xa = v.dev(x0css, 0)[0]; xb = v.dev(min(pc["x"] - 2, w["x"] + w["w"] - 2), 0)[0]
    ya = v.dev(0, w["y"])[1]; yb = v.dev(0, desk["y"] - 2)[1]
    opaque = set()
    for yy in range(16):
        for xx in range(16):
            if any(sheet.getpixel((c * 16 + xx, row * 16 + yy))[3] > 0 for c in range(sheet.width // 16)):
                opaque.add((xx, yy))
    total = aligned = 0
    def op(px, py):
        return ((px - x0) // kdev, (py - y0) // kdev) in opaque
    for y in range(max(0, ya), min(v.im.height, yb)):
        for x in range(max(0, xa) + 1, min(v.im.width, xb)):
            if v.im.getpixel((x, y)) != v.im.getpixel((x - 1, y)) and op(x, y) and op(x - 1, y):
                total += 1
                if (x - x0) % kdev == 0: aligned += 1
    for x in range(max(0, xa), min(v.im.width, xb)):
        for y in range(max(0, ya) + 1, min(v.im.height, yb)):
            if v.im.getpixel((x, y)) != v.im.getpixel((x, y - 1)) and op(x, y) and op(x, y - 1):
                total += 1
                if (y - y0) % kdev == 0: aligned += 1
    return {"kDevice": kdev, "transitions": total, "aligned": aligned, "alignedRatio": r3(aligned / total) if total else None}

OUT["general"]["pixelConsistency"] = {}
for k in ("390", "375", "1280"):
    v = V.get(decor_key(k)); g = G.get(decor_key(k), {})
    if not v: continue
    excl = [g.get("pc")]
    if g.get("desk"):
        excl.append({"x": g["desk"]["x"], "y": g["desk"]["y"], "w": g["desk"]["w"], "h": g["desk"]["h"] + (g.get("desk_edge") or {}).get("h", 0)})
    OUT["general"]["pixelConsistency"][k] = {
        "cooler": always_opaque_uniformity(v, g.get("cooler")),
        "pc": always_opaque_uniformity(v, g.get("pc")),
        "workerUnoccluded": always_opaque_uniformity(v, g.get("worker"), exclude=excl),
        "workerAlignClean": worker_align_alpha(v, g),
        "workerAlignNoGlow": worker_align_alpha(v, g, xmin_override=(g["lamp_pole"]["x"] + 1.03 * g["u"] + 2) if g.get("lamp_pole") else None),
        "spriteDestDevice": [{"name": sp["name"], "destDevice": [r1(sp["w"] * v.dsf), r1(sp["h"] * v.dsf)],
                              "multipleOf16": (abs((sp["w"] * v.dsf) % 16) < 0.01 and abs((sp["h"] * v.dsf) % 16) < 0.01)}
                             for sp in v.sprites],
    }

OUT["warnings"] = WARN
json.dump(OUT, open(os.path.join(DIR, "metrics.json"), "w"), ensure_ascii=False, indent=1)

def pr(k, v): print(f"{k}: {json.dumps(v, ensure_ascii=False)}")
print("=== 修复1 首购布局 ===")
for tag in ("390", "375", "1280"):
    f = OUT["firstBuy"][tag]
    pr(tag, {"before": f["before"], "after": f["after"], "delta": f["delta"],
             "groundDeltaFrame": f.get("groundDeltaFrame"), "groundDeltaImage": f.get("groundDeltaImage"),
             "sampler": f.get("sampler")})
pr("shopNextReserved", OUT["firstBuy"]["shopNextReserved"])
pr("390coffeeNext", OUT["firstBuy"]["390"].get("coffeeNextText"))
pr("buyAll9", {k: {"canvas": v.get("canvas"), "grantShiftCards": v.get("grantShiftCards")} for k, v in OUT["firstBuy"]["buyAll9"].items()})
print("=== 修复2 任务条浮层 ===")
for k, q in OUT["questOverlay"].items():
    if isinstance(q, dict) and "tag" in q:
        pr(k, {"questRect": q["questRect"], "pctOfCanvas": q["pctOfCanvas"], "pe": q["pointerEvents"],
               "tapDelta": q["tapDelta"], "tapHitCount": q["tapHitCount"], "below": (q["belowBand"] or {}).get("delta"),
               "taps": [t["delta"] for t in q["taps"]], "covered": None})
pr("covered", OUT["questOverlay"]["coveredSceneObjects390"])
print("=== 修复3 台灯 ===")
for k, x in OUT["fix3_lamp"].items():
    pr(k, {kk: x.get(kk) for kk in ("pole", "shade", "poleVisiblePct", "poleRowsCoveredGe60", "poleRowsZero", "poleBottomVsDeskTop",
                                    "shadeVisibleRatio", "poleXmug", "poleXfiles", "poleXpc", "drawOrder", "shadeXwindow", "shadeXcurtains")})
print("=== 修复4 老板面板 ===")
for k in ("round1", "round2"):
    x = OUT["fix4_boss"][k]
    pr(k, {"before": x.get("before", {}).get("background"), "after": x.get("after", {}).get("background"),
           "opacity": x.get("after", {}).get("opacity"), "interior": x.get("interior"), "rightStrip": x.get("rightStrip"),
           "badgeColorPxInsidePanel": x.get("badgeColorPxInsidePanel")})
pr("bossResult", {"visibleMs": OUT["fix4_boss"]["resultVisibleMs"], "settleMs": OUT["fix4_boss"]["settleMs"],
                  "texts": OUT["fix4_boss"]["resultTexts"]})
print("=== P3 ===")
pr("boardNote", {k: {kk: x.get(kk) for kk in ("text", "fontSize", "charCount", "endsWithDanglingPunct", "pixelTextBBox", "pixelTextRightInside")} for k, x in p3["boardNote"].items()})
pr("catbed", {k: {kk: x.get(kk) for kk in ("bedBottomVsGround", "shadowTopMinusBedBottom", "pixelShadowGapCss", "legBedGapMin")} for k, x in p3["catbed"].items()})
pr("fabBadges", {k: {b: {kk: vv.get(kk) for kk in ("bboxProtrusion", "circleOverhangGeom", "outsideCirclePxDevice", "maxOutsideCirclePx")} for b, vv in x.items()} for k, x in p3["fabBadges"].items()})
pr("bossPicked", p3["bossPicked"])
pr("fabRug", {k: v["area"] for k, v in p3["fabRug"].items()})
pr("chandelier", {k: {kk: x.get(kk) for kk in ("shadeXwindow", "shadeXwindow_top", "pixelShadePxInWindowRect", "pixelShadePxInRightCurtain")} for k, x in p3["chandelier"].items()})
pr("layout", {k: {kk: layout[k].get(kk) for kk in ("leftBlank", "rightBlank")} for k in ("390", "375", "1280")})
pr("canvasHeights", layout["canvasHeights"])
print("=== 通用 ===")
for k, x in OUT["general"].items():
    if k == "spriteAlign": continue
    pr(k, {kk: x.get(kk) for kk in ("workerBottomVsDeskBoardBottom", "pixelBlackInDeskBoard", "pixelBlackBelowDeskBoard",
                                    "monitorXworker", "faceVsMonitor", "grounding", "wallOverlaps", "prop2Overlaps")})
pr("spriteAlign", OUT["general"]["spriteAlign"])
pr("baseline_v108", OUT["baseline_v108"])
pr("feel", {k: feel[k] for k in ("panels", "cardsCloseMs", "bossVisibleMs", "screenshotDiscipline", "inputKinds")})
print("=== 与 v1.0.8 基线 ===")
pr("vs_v108", OUT["layout"]["vs_v108"])
pr("groundAbs", OUT["layout"]["ground"])
print("=== 像素一致性 ===")
for k, x in OUT["general"].get("pixelConsistency", {}).items():
    pr(k, {kk: (vv if not isinstance(vv, dict) else {a: b for a, b in vv.items() if a in ("uniformRatio", "alwaysOpaqueBlocks", "alignedRatio", "kDevice", "transitions")})
           for kk, vv in x.items() if kk != "spriteDestDevice"})
    pr(k + "-sprites", [sp for sp in x["spriteDestDevice"]])
print("=== 修复4 补充 ===")
for k in ("round1", "round2"):
    x = OUT["fix4_boss"][k]
    pr(k, {"badgeColorPxInRightStrip": x.get("badgeColorPxInRightStrip"), "rightStrip": x.get("rightStrip"), "fabOverlapsBox": x.get("fabOverlapsBox")})