#!/usr/bin/env python3
# v1.0.6 第二轮复审：像素级量测
# 数据源：evidence.json（Canvas 绘制调用录制的真实几何，CSS 坐标）+ 纯 canvas 截图（dpr=2 设备像素）
import json, os
import numpy as np
from PIL import Image

BASE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(BASE, "evidence.json")))
OUT = {}

WORKER_PALETTE = [(0,0,0),(121,65,0),(255,255,255),(133,133,133),(227,81,0),(178,178,178),(65,146,195),(235,235,235)]
FLOOR_COLORS = [(106,88,74),(122,102,86),(76,63,55)]

def hex2rgb(h):
    h = h.lstrip("#"); return tuple(int(h[i:i+2],16) for i in (0,2,4))

def load_img(path):
    arr = np.array(Image.open(path).convert("RGB"))
    return arr

def R(rects, color, pred=None):
    out = [r for r in rects if r["color"] == color and (pred is None or pred(r))]
    return out

def one(rects, color, pred=None):
    xs = R(rects, color, pred)
    return xs[0] if xs else None

def bbox_union(items):
    items = [i for i in items if i]
    if not items: return None
    x = min(i["x"] for i in items); y = min(i["y"] for i in items)
    x2 = max(i["x"]+i["w"] for i in items); y2 = max(i["y"]+i["h"] for i in items)
    return {"x": round(x,2), "y": round(y,2), "w": round(x2-x,2), "h": round(y2-y,2)}

def inflate(b, m):
    if not b: return None
    return {"x": round(b["x"]-m,2), "y": round(b["y"]-m,2), "w": round(b["w"]+2*m,2), "h": round(b["h"]+2*m,2)}

def ov(a, b):
    if not a or not b: return {"w":0,"h":0,"area":0,"positive":False}
    w = min(a["x"]+a["w"], b["x"]+b["w"]) - max(a["x"], b["x"])
    h = min(a["y"]+a["h"], b["y"]+b["h"]) - max(a["y"], b["y"])
    return {"w": round(max(w,0),1), "h": round(max(h,0),1), "area": round(max(w,0)*max(h,0),1), "positive": w > 0.6 and h > 0.6}

def px2css(v, ratio): return round(v/ratio, 1)
def css2px(v, ratio): return int(round(v*ratio))

# ---------------- 从录制帧提取道具 bbox（CSS，画布内坐标） ----------------
def extract_props(g):
    rects = g["rects"]; vw = g["canvasW"]; s = vw / (vw/16) if False else None
    desk = one(rects, "#8a6a4a")
    desk_edge = one(rects, "#4a3021", lambda r: desk and abs(r["w"]-desk["w"]) < 3)
    fridge = one(rects, "#d8e3ea")
    plant_pot = one(rects, "#a4643f", lambda r: r["x"] < vw*0.35)
    cat_rim = one(rects, "#c47a4f")
    cat_bottom = one(rects, "#a4643f", lambda r: r["x"] > vw*0.35)
    rug = one(rects, "#a97556")
    board = one(rects, "#b8a982")
    aq = one(rects, "#3f6f8a")
    proj = one(rects, "#6f7488")
    win = one(rects, "#5fa9d6")
    curtains = R(rects, "#9d4e4b")
    lamp_shade = one(rects, "#ffd76e", lambda r: r["w"] > 25)
    lamp_pole = one(rects, "#8a8f9c", lambda r: r["w"] < 20 and r["h"] > 40)
    clock_arc = None
    for a in g["arcs"]:
        if a["fill"] == "#e8e2d0": clock_arc = a
    chair = one(rects, "#4a3b52")
    legs = R(rects, "#6d5238", lambda r: r["h"] > 50)
    # 桌板厚度/描边
    if curtains:
        props_curtain_left = curtains[0]
        props_curtain_right = curtains[1] if len(curtains) > 1 else None
    else:
        props_curtain_left = props_curtain_right = None
    props = {
        "curtain_left": props_curtain_left, "curtain_right": props_curtain_right,
        "desk": desk, "desk_edge": desk_edge, "fridge": fridge, "plant": plant_pot,
        "cat_rim": cat_rim, "cat_bottom": cat_bottom, "rug": rug, "board": board,
        "aquarium": aq, "projector": proj, "window": win, "curtains": curtains,
        "lamp_shade": lamp_shade, "lamp_pole": lamp_pole, "chair": chair, "legs": legs,
        "worker": g["worker"], "pc": g["pc"], "cooler": g["cooler"],
    }
    # 推导复合 bbox
    if desk:
        props["desk_board_bottom"] = round(desk["y"]+desk["h"],2)
        props["desk_outline_bottom"] = round(desk_edge["y"]+desk_edge["h"],2) if desk_edge else None
    if cat_rim or cat_bottom:
        cat_outline = one(rects, "#262b42", lambda r: cat_rim and abs(r["w"]-(cat_rim["w"]+4.8)) < 2 and abs(r["y"]-(cat_rim["y"]-1.44)) < 2)
        props["catbed"] = bbox_union([cat_rim, cat_bottom, cat_outline])
    if clock_arc:
        # 圆：stroke lineWidth = max(2, scale) → 外扩 lw/2
        s = g["canvasW"] / (g["canvasW"])  # placeholder
        lw = max(2, round(g["canvasW"]/130)) if g["canvasW"] > 0 else 3
        r = clock_arc["r"]
        props["clock"] = {"x": round(clock_arc["x"]-r-lw/2,2), "y": round(clock_arc["y"]-r-lw/2,2),
                          "w": round(2*r+lw,2), "h": round(2*r+lw,2), "cx": clock_arc["x"], "cy": clock_arc["y"], "r": r}
    if board:
        props["board_outline"] = inflate(board, 0.06*16*(g["canvasW"]/130 if False else 1))
    return props

# ---------------- 每视口 ----------------
def analyze(vp, canvas_key, geom_key):
    g = D["geometry"][geom_key]
    arr = load_img(D["canvas"][canvas_key]["file"])
    ratio = arr.shape[1] / D["canvas"][canvas_key]["cssW"]
    cssW = D["canvas"][canvas_key]["cssW"]; cssH = D["canvas"][canvas_key]["cssH"]
    groundY = g["groundY"]
    props = extract_props(g)
    scale = round(g["canvasW"]/130) if g["canvasW"] <= 520 else 4  # 粗略
    res = {"canvas_file": D["canvas"][canvas_key]["file"].split("/")[-1], "ratio": ratio,
           "css": {"w": cssW, "h": cssH}, "canvasW": g["canvasW"], "canvasH": g["canvasH"],
           "groundY": groundY, "floorH": g["floorH"], "floorPct": round(g["floorH"]/g["canvasH"]*100,2),
           "scale_guess": scale, "props": props,
           "draw_order": {"worker_before_desk": None}}

    # 绘制顺序（worker 必须早于桌板 → 才可能被桌沿遮住）
    names = [x["name"] for x in g["images"]]
    desk_idx = next((i for i,o in enumerate(g["rects"]) if o["color"] == "#8a6a4a"), None)
    # 无法直接比较不同数组顺序；用 worker 之后是否绘制 desk：在原始 ops 顺序里 images/rects 交错，这里用近似
    res["draw_order"] = {"worker_image_present": "worker-1.png" in names or any(n.startswith("worker-") for n in names),
                          "desk_rect_present": desk_idx is not None}

    # ① 脚
    w = props["worker"]; desk = props["desk"]
    if w and desk:
        board_bottom = props["desk_board_bottom"]; outline_bottom = props["desk_outline_bottom"]
        rr = {"worker_bottom_css": round(w["y"]+w["h"],1),
              "desk_board_top_css": desk["y"], "desk_board_bottom_css": board_bottom,
              "desk_outline_bottom_css": outline_bottom,
              "worker_below_board_css": round(w["y"]+w["h"]-board_bottom,1),
              "worker_below_outline_css": round(w["y"]+w["h"]-outline_bottom,1),
              "hidden_by_board": (w["y"]+w["h"]) <= board_bottom + 0.01,
              "overlap_into_board_css": round(min(w["y"]+w["h"], board_bottom) - max(w["y"], desk["y"]),1)}
        # 像素：桌板描边以下 → 地面-1 的区域，出现"人物精灵调色板"颜色 = 脚露出
        y0 = css2px(outline_bottom+1, ratio); y1 = css2px(groundY-1, ratio)
        x0 = css2px(w["x"], ratio); x1 = css2px(w["x"]+w["w"], ratio)
        reg = arr[y0:y1, x0:x1, :].astype(int)
        foreign = 0; foreign_colors = {}
        if reg.size:
            for c in WORKER_PALETTE:
                m = np.all(np.abs(reg - np.array(c)) <= 6, axis=-1)
                n = int(m.sum())
                if n: foreign_colors[str(c)] = n; foreign += n
        rr["region_css"] = {"y0": round(outline_bottom+1,1), "y1": round(groundY-1,1), "x0": w["x"], "x1": round(w["x"]+w["w"],1)}
        rr["palette_px_found"] = foreign
        rr["palette_colors"] = foreign_colors
        rr["region_px"] = int(reg.shape[0]*reg.shape[1]) if reg.size else 0
        rr["verdict"] = "脚被桌板完全遮住（下方无人物像素）" if foreign == 0 else "脚露出"
        res["feet"] = rr

    # ② 显示器 vs 人脸
    pc = props["pc"]
    if pc and w:
        y0 = css2px(w["y"], ratio); y1 = css2px(w["y"]+w["h"]*0.55, ratio)
        x0 = css2px(w["x"], ratio); x1 = css2px(w["x"]+w["w"], ratio)
        reg = arr[y0:y1, x0:x1, :].astype(int)
        eye = {"x_max_css": None, "n": 0}
        if reg.size:
            m = np.all(reg >= 250, axis=-1)  # 纯白 (255,255,255) = 眼睛高光
            ys, xs = np.where(m)
            if len(xs):
                eye = {"x_max_css": round(w["x"] + (xs.max()+1)/ratio, 1), "x_min_css": round(w["x"] + xs.min()/ratio, 1),
                       "y_range_css": [round(w["y"]+ys.min()/ratio,1), round(w["y"]+(ys.max()+1)/ratio,1)], "n": int(len(xs))}
        res["face_monitor"] = {"worker": w, "pc": pc, "overlap_css": ov(w, pc),
            "pc_left_css": pc["x"], "eye_white": eye,
            "face_clear": (eye["x_max_css"] is not None and eye["x_max_css"] < pc["x"])}

    # ③ 道具底边贴地
    def bottom_of(b): return round(b["y"]+b["h"],2) if b else None
    pb = {}
    for name, key in [("fridge","fridge"),("plant","plant"),("catbed","catbed"),("cooler","cooler"),("rug","rug")]:
        b = props.get(key)
        if not b: continue
        bot = bottom_of(b)
        pb[name] = {"bottom_css": bot, "vs_ground_css": round(bot-groundY,2)}
    if props.get("lamp_pole") and desk:
        lp = props["lamp_pole"]
        pb["lamp_pole"] = {"bottom_css": bottom_of(lp), "vs_desk_top_css": round(bottom_of(lp)-desk["y"],2)}
    if props.get("legs"):
        pb["desk_legs"] = [{"bottom_css": bottom_of(l), "vs_ground_css": round(bottom_of(l)-groundY,2)} for l in props["legs"]]
    res["prop_bottoms"] = pb

    # 像素贴地校验：道具底部最后一行 & 地面第一行颜色
    probes = {}
    for name, key, cols in [("cooler","cooler",[0.3,0.5,0.7]),("fridge","fridge",[0.3,0.5,0.7]),
                            ("plant","plant",[0.3,0.6]),("catbed","catbed",[0.2,0.5,0.8])]:
        b = props.get(key)
        if not b: continue
        bot_css = b["y"]+b["h"]
        samples = []
        for cf in cols:
            x = css2px(b["x"]+b["w"]*cf, ratio)
            rows = []
            for dy in [-2,-1,0,1,2,3]:
                yy = css2px(bot_css+dy, ratio)
                if 0 <= yy < arr.shape[0]:
                    rows.append({"dy_css": round(bot_css+dy-groundY,1), "rgb": arr[yy,x].tolist()})
            samples.append({"col": cf, "rows": rows})
        probes[name] = samples
    res["ground_pixel_probe"] = probes

    # ④ 道具/墙饰两两互穿（真实 bbox）
    P = dict(props)
    if P.get("board"): P["board"] = inflate(P["board"], 0.06*16*(scale/1))  # 描边
    if P.get("aquarium"): P["aquarium"] = inflate(P["aquarium"], 0.08*16*scale)
    pairs = {}
    names7 = [("cooler","cooler"),("fridge","fridge"),("plant","plant"),("catbed","catbed"),
              ("clock","clock"),("aquarium","aquarium"),("board","board")]
    for i in range(len(names7)):
        for j in range(i+1, len(names7)):
            a, b = names7[i][1], names7[j][1]
            pairs[names7[i][0]+"×"+names7[j][0]] = ov(P.get(a), P.get(b))
    extra = [("lamp_shade×window","lamp_shade","window"),
             ("lamp_shade×curtain_left","lamp_shade","curtain_left"),("lamp_shade×curtain_right","lamp_shade","curtain_right"),
             ("aquarium×curtain_left","aquarium","curtain_left"),("aquarium×curtain_right","aquarium","curtain_right"),
             ("projector×window","projector","window"),("projector×clock","projector","clock"),
             ("clock×window","clock","window"),("aquarium×window","aquarium","window"),
             ("aquarium×curtain","aquarium","curtain"),("board×window","board","window"),
             ("pc×worker","pc","worker"),("chair×worker","chair","worker"),
             ("catbed×rim_tail","catbed","cat_bottom")]
    for name, a, b in extra:
            pairs[name] = ov(P.get(a), P.get(b))
    # legs 是列表：catbed vs 每条桌腿
    if P.get("catbed") and P.get("legs"):
        pairs["catbed×legs"] = max([ov(P["catbed"], l) for l in P["legs"]], key=lambda o: o["area"])
    res["overlaps"] = pairs
    res["wall_decor_drawn"] = {"aquarium": P.get("aquarium") is not None, "board": P.get("board") is not None,
                               "projector": P.get("projector") is not None, "clock": P.get("clock") is not None}

    # ⑤ 精灵整数倍：源 PNG 的每个不透明像素 == 渲染画面里 k×k 的同色设备像素块（NEAREST 无糊边）
    sprite_dir = os.path.join(BASE, "..", "..", "public", "assets", "sprites")
    def exact_sprite(b, sheet, cols, rows, cand_frames, label, row_limit=None):
        if not b: return None
        src = np.array(Image.open(os.path.join(sprite_dir, sheet)).convert("RGBA"))
        k = int(round(b["w"]*ratio/16))
        x0 = css2px(b["x"], ratio); y0 = css2px(b["y"], ratio)
        best = None
        for (col, row) in cand_frames:
            fr = src[row*16:(row+1)*16, col*16:(col+1)*16]
            checked = 0; okc = 0; bad_samples = []
            maxr = 16 if row_limit is None else row_limit
            for j in range(maxr):
                for i in range(16):
                    px = fr[j, i]
                    if px[3] != 255: continue   # 只看完全不透明像素（半透明/透明跳过）
                    checked += 1
                    block = arr[y0+j*k:y0+(j+1)*k, x0+i*k:x0+(i+1)*k]
                    if block.shape[0] != k or block.shape[1] != k:
                        bad_samples.append({"src":[i,j],"err":"out"}); continue
                    target = np.array([int(px[0]), int(px[1]), int(px[2])])
                    uniform = bool(np.all(np.all(block == block[0,0], axis=-1)))
                    match = uniform and bool(np.all(np.abs(block[0,0]-target) <= 1))
                    if match: okc += 1
                    elif len(bad_samples) < 6:
                        bad_samples.append({"src":[i,j],"expect":target.tolist(),"got":block[0,0].tolist(),"uniform":uniform})
            if best is None or okc > best["ok"]:
                best = {"frame": [col,row], "checked": checked, "ok": okc, "bad_sample": bad_samples}
        if best:
            best.update({"label": label, "device_px_per_src_px": k,
                         "all_exact": best["ok"] == best["checked"] and best["checked"] > 20,
                         "match_ratio": round(best["ok"]/max(1,best["checked"]), 4)})
        return best
    sprites = {}
    sprites["cooler"] = exact_sprite(props["cooler"], "watercooler.png", 7, 1, [(c,0) for c in range(7)], "饮水机整只")
    sprites["worker_upper"] = exact_sprite(w, "worker-1.png", 4, 10, [(c,2) for c in range(4)] + [(c,5) for c in range(4)],
                                          "人物上半身（源像素级）", row_limit=12)
    sprites["pc"] = exact_sprite(pc, "computer.png", 5, 10, [(c,0) for c in range(5)], "显示器整只")
    res["sprite_integer"] = sprites

    # 显示器/马克杯：桌面右端马克杯压键盘（已知 P2）
    mug = one(g["rects"], "#ddd6c6")
    if mug and pc:
        res["mug_vs_pc"] = {"mug_css": mug, "pc_css": pc, "overlap": ov(mug, pc)}
    # ⑥ 公告板便签文字
    board = props.get("board")
    if board:
        yellow = one(g["rects"], "#f3e27a")
        green = one(g["rects"], "#9fe0a0")
        note = {"yellow_note": yellow, "green_note": green}
        txt_rgb = np.array(hex2rgb("#3a3020"))
        y0 = css2px(board["y"]-4, ratio); y1 = css2px(board["y"]+board["h"]+4, ratio)
        x0 = css2px(board["x"]-40, ratio); x1 = css2px(board["x"]+board["w"]+40, ratio)
        reg = arr[y0:y1, x0:x1, :].astype(int)
        m = np.all(np.abs(reg - txt_rgb) <= 10, axis=-1)
        ys, xs = np.where(m)
        if len(xs):
            tb = {"x": round(x0/ratio + xs.min()/ratio,1), "y": round(y0/ratio + ys.min()/ratio,1),
                  "w": round((xs.max()+1-xs.min())/ratio,1), "h": round((ys.max()+1-ys.min())/ratio,1)}
            tb["x2"] = round(tb["x"]+tb["w"],1); tb["y2"] = round(tb["y"]+tb["h"],1)
        else: tb = None
        inside = None; overflow = None
        if tb and yellow:
            inside = (tb["x"] >= yellow["x"]-0.6 and tb["x2"] <= yellow["x"]+yellow["w"]+0.6 and
                      tb["y"] >= yellow["y"]-0.6 and tb["y2"] <= yellow["y"]+yellow["h"]+0.6)
            overflow = round(tb["x2"] - (yellow["x"]+yellow["w"]), 1)
        # 文字像素数量 & 是否越过板面描边右缘
        board_right = board["x"] + board["w"]
        txt_px = int(len(xs))
        board_outline = None
        for r0 in R(g["rects"], "#262b42"):
            if abs(r0["y"]-(board["y"]-3.0)) < 6 and r0["w"] > board["w"]:
                board_outline = r0; break
        note_text = next((t for t in g["texts"] if t["font"] == "bold 8px system-ui"), None)
        res["board_note"] = {"board_css": board, "yellow_note_css": yellow, "green_note_css": green,
                             "board_outline_css": board_outline, "drawn_text": note_text,
                             "text_css": tb, "text_px": txt_px, "text_inside_yellow_note": inside,
                             "overflow_right_of_note_css": overflow,
                             "note_right_css": round(yellow["x"]+yellow["w"],1) if yellow else None,
                             "board_right_css": round(board_right,1),
                             "board_outline_right_css": round(board_outline["x"]+board_outline["w"],1) if board_outline else None,
                             "note_overhang_outline_css": round(yellow["x"]+yellow["w"]-(board_outline["x"]+board_outline["w"]),1) if (yellow and board_outline) else None,
                             "text_above_note_css": round(yellow["y"]-tb["y"],1) if (tb and yellow) else None}
    else:
        res["board_note"] = {"drawn": False, "reason": "短屏不画公告板"}

    # ⑦ 直边是否抗锯齿（在若干已知直边处取 8px 窗口，统计非常规色）
    def hard_edge(name, y_css, x_css, span=5):
        yy = css2px(y_css, ratio)
        xs = [css2px(x_css+d, ratio) for d in range(-span, span+1)]
        cols = [arr[yy, x].tolist() for x in xs if 0 <= x < arr.shape[1]]
        return {"name": name, "colors": cols, "unique": len({tuple(c) for c in cols})}
    edges = []
    if desk:
        edges.append(hard_edge("桌右缘", desk["y"]+desk["h"]/2, desk["x"]+desk["w"]))
        edges.append(hard_edge("桌板顶", desk["y"], desk["x"]+desk["w"]/2))
    if props.get("fridge"):
        edges.append(hard_edge("冰箱左缘", props["fridge"]["y"]+props["fridge"]["h"]/2, props["fridge"]["x"]))
    res["hard_edges"] = edges
    return res

OUT["390"] = analyze("390", "390", "390")
OUT["375"] = analyze("375", "375", "375")
OUT["1280"] = analyze("1280", "1280", "1280")
OUT["390_nodecor"] = analyze("390", "390-nodecor", "390-nodecor")

# ---------------- DOM：角标 / 按钮 / FAB vs 场景 ----------------
dom = D["dom"]
domres = {}
for vp in ["390", "375", "1280"]:
    dm = dom.get(vp)
    if not dm: continue
    stage = dm["stage"]; geo = D["geometry"][vp]
    fabs = {}
    for f in dm["fabList"]:
        badges = [{"cls": b["cls"], "text": b["text"],
                   "rect": {k: round(b["rect"][k],1) for k in ["x","y","w","h"]},
                   "text_complete": (not b["overflowX"]),
                   "scrollW": b["scrollW"], "clientW": b["clientW"],
                   "text_px_per_char": round(b["rect"]["w"]/max(1,len(b["text"])),1)} for b in f["badges"]]
        fabs[f["id"]] = {"rect": {k: round(f["rect"][k],1) for k in ["x","y","w","h"]},
                         "radius": f["radius"], "fontSize": f["fontSize"], "badges": badges}
    allb = [(fid, b) for fid, f in fabs.items() for b in f["badges"]]
    bad_ov = []
    for i in range(len(allb)):
        for j in range(i+1, len(allb)):
            a, b = allb[i][1]["rect"], allb[j][1]["rect"]
            r = ov(a, b)
            bad_ov.append({"a": allb[i][0]+"."+allb[i][1]["cls"], "b": allb[j][0]+"."+allb[j][1]["cls"], **r})
    protrude = {}
    for fid, f in fabs.items():
        for b in f["badges"]:
            br, fr = b["rect"], f["rect"]
            protrude[fid+"."+b["cls"]] = {
                "left": round(fr["x"]-br["x"],1), "right": round((br["x"]+br["w"])-(fr["x"]+fr["w"]),1),
                "top": round(fr["y"]-br["y"],1), "bottom": round((br["y"]+br["h"])-(fr["y"]+fr["h"]),1),
                "wider_than_button": round(br["w"]-fr["w"],1)}
    # 场景道具 → 页面坐标；与 FAB 相交
    scene_page = {}
    props = OUT[vp]["props"]
    for name in ["cooler","catbed","fridge","plant","board","aquarium","clock","projector","worker","pc"]:
        b = props.get(name)
        if b:
            scene_page[name] = {"x": round(stage["x"]+b["x"],1), "y": round(stage["y"]+b["y"],1),
                                "w": b["w"], "h": b["h"]}
    fab_ov = []
    for fid, f in fabs.items():
        for sname, sr in scene_page.items():
            r = ov(f["rect"], sr)
            if r["positive"]:
                fab_ov.append({"fab": fid, "scene": sname, **r})
    domres[vp] = {"fabs": fabs, "badge_overlaps_positive": [x for x in bad_ov if x["positive"]],
                  "badge_protrude": protrude, "fab_scene_overlaps": fab_ov,
                  "stage": stage, "app": dm["app"], "canvas_side_gaps":
                  {"left": round(stage["x"],1), "right": round(dm["vp"]["w"]-(stage["x"]+stage["w"]),1)},
                  "onboarding": dm["onboarding"],
                  "buttons": {k: v for k, v in dm["btns"].items() if v}}
OUT["dom"] = domres

# ---------------- 汇总 ----------------
summ = {}
for vp in ["390","375","1280","390_nodecor"]:
    r = OUT[vp]
    s = {"floorPct": r["floorPct"], "groundY": r["groundY"], "canvas": r["css"]}
    if "feet" in r: s["feet"] = r["feet"]
    s["prop_bottoms"] = r["prop_bottoms"]
    s["wall_decor_drawn"] = r["wall_decor_drawn"]
    s["overlap_positive"] = {k: v for k, v in r["overlaps"].items() if v["positive"]}
    s["board_note"] = r.get("board_note")
    s["sprite_integer"] = r["sprite_integer"]
    s["face_monitor"] = r.get("face_monitor")
    s["hard_edges"] = [{"name": e["name"], "unique_colors": e["unique"]} for e in r["hard_edges"]]
    summ[vp] = s
OUT["summary"] = summ

def _d(o):
    try: return o.item()
    except Exception: return str(o)
def jd(o):
    return json.dumps(o, ensure_ascii=False, default=_d)
json.dump(OUT, open(os.path.join(BASE, "metrics.json"), "w"), ensure_ascii=False, indent=1, default=_d)

print("=" * 70)
for vp in ["390","375","1280"]:
    s = summ[vp]; r = OUT[vp]
    print(f"\n### {vp}  画布 {r['css']}  地面y={s['groundY']} 地板 {s['floorPct']}%  scale≈{r['scale_guess']}")
    if "feet" in s:
        f = s["feet"]
        print(f"  ①脚: worker底 {f['worker_bottom_css']} / 桌板底 {f['desk_board_bottom_css']} / 描边底 {f['desk_outline_bottom_css']}"
              f" → 比桌板低 {f['worker_below_board_css']}px, 比描边低 {f['worker_below_outline_css']}px, hidden={f['hidden_by_board']}"
              f" | 桌板下方人物调色板像素={f['palette_px_found']} → {f['verdict']}")
    print("  ②脸/显示器:", jd(s.get("face_monitor", {})))
    print("  ③贴地:", jd({k: (v if not isinstance(v, list) else v) for k, v in s["prop_bottoms"].items()}))
    print("  ④墙饰:", jd(s["wall_decor_drawn"]))
    print("     正相交:", jd(s["overlap_positive"]))
    print("  ⑤精灵整数:", jd(s["sprite_integer"]))
    print("  ⑥便签:", jd({k: s["board_note"].get(k) for k in ["yellow_note_css","text_css","text_inside_yellow_note","overflow_right_of_note_css","note_right_css","board_right_css"]}))
    print("  ⑦直边:", jd(s["hard_edges"]))

n = summ["390_nodecor"]
print("\n### 390 无家具对照（脚部判定零干扰）")
print("  ①脚:", jd(n["feet"]))

print("\n=== DOM ===")
for vp in domres:
    d = domres[vp]
    print(f"{vp} 按钮:", jd(d["badge_protrude"]))
    print(f"{vp} 角标重叠:", jd(d["badge_overlaps_positive"]))
    print(f"{vp} FAB压场景:", jd(d["fab_scene_overlaps"]))
    print(f"{vp} 画布两侧留白:", d["canvas_side_gaps"], " 按钮尺寸:", {k.split('#')[-1]: (v["w"], v["h"]) for k, v in d["buttons"].items() if k in ["#btn-arcade","#btn-team","#cards-skip","#welcome-ok","#team-close","#journal-close","#arcade-close"]})