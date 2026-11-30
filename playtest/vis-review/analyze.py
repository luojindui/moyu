# 视觉评审量测：裁切放大 / 像素网格 / 抗锯齿 / 亮度 / 几何表
import json, os, math
from PIL import Image, ImageDraw

BASE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(BASE, 'raw')
OUT = BASE

def lum(rgb):
    def f(c):
        c = c/255
        return c/12.92 if c <= 0.04045 else ((c+0.055)/1.055)**2.4
    r, g, b = rgb[:3]
    return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b)

def crop(im, box, scale, path):
    c = im.crop(tuple(int(v) for v in box))
    c = c.resize((c.width*scale, c.height*scale), Image.NEAREST)
    c.save(path)
    return c

def gridcrop(im, box, up, path, cell):
    c = im.crop(tuple(int(v) for v in box))
    c = c.resize((c.width*up, c.height*up), Image.NEAREST)
    d = ImageDraw.Draw(c)
    for i in range(1, c.width//(cell*up)+1):
        d.line([(i*cell*up, 0), (i*cell*up, c.height)], fill=(255, 0, 180, 110))
    for i in range(1, c.height//(cell*up)+1):
        d.line([(0, i*cell*up), (c.width, i*cell*up)], fill=(255, 0, 180, 110))
    c.save(path)
    return c

def runs_row(px, y, x0, x1):
    runs = []; cur = None; start = x0
    for x in range(x0, x1):
        c = px[x, y]
        if c != cur:
            if cur is not None: runs.append({'start': start, 'len': x-start, 'color': cur})
            cur = c; start = x
    runs.append({'start': start, 'len': x1-start, 'color': cur})
    return runs

def runs_col(px, x, y0, y1):
    runs = []; cur = None; start = y0
    for y in range(y0, y1):
        c = px[x, y]
        if c != cur:
            if cur is not None: runs.append({'start': start, 'len': y-start, 'color': cur})
            cur = c; start = y
    runs.append({'start': start, 'len': y1-start, 'color': cur})
    return runs

def decode_frame(frames, scale, vw_css):
    """把一帧 draw ops 转成虚拟单位几何"""
    f = frames[0]
    # 首 op = 墙面矩形 (0,0,vw*scale, groundY*scale)
    vw = f[0][3] / scale
    groundY = f[0][4] / scale
    canvas_h = None
    out = []
    for op in f:
        k = op[0]
        if k == 'r':
            _, x, y, w, h, c = op
            out.append({'k': 'rect', 'c': c, 'x': x/scale, 'y': y/scale, 'w': w/scale, 'h': h/scale})
        elif k == 'i':
            _, sx, sy, sw, sh, dx, dy, dw, dh, name = op
            out.append({'k': 'img', 'name': name, 'sx': sx, 'sy': sy, 'x': dx/scale, 'y': dy/scale, 'w': dw/scale, 'h': dh/scale})
        elif k == 'a':
            _, x, y, r, fill, stroke = op
            out.append({'k': 'arc', 'x': x/scale, 'y': y/scale, 'r': r/scale, 'c': fill})
        elif k == 't':
            out.append({'k': 'text', 'text': op[1], 'x': op[2]/scale, 'y': op[3]/scale, 'font': op[5]})
    return {'vw': vw, 'groundY': groundY, 'ops': out}

def bbox_by_color(ops, color, min_w=1):
    sel = [o for o in ops if o['k'] == 'rect' and o['c'] == color]
    if not sel: return None
    x0 = min(o['x'] for o in sel); y0 = min(o['y'] for o in sel)
    x1 = max(o['x']+o['w'] for o in sel); y1 = max(o['y']+o['h'] for o in sel)
    return {'x': x0, 'y': y0, 'w': x1-x0, 'h': y1-y0}

def u(v): return v/16

def main():
    report = {}
    # ================= 几何表：390 装修 =================
    fr390 = json.load(open(os.path.join(RAW, 'drawcalls-decor-390.json')))
    g390 = decode_frame(fr390, 3, 390)
    report['geo390'] = {}
    ops = g390['ops']
    # 逐 props 提取
    prop390 = {}
    img = [o for o in ops if o['k'] == 'img']
    for o in img:
        prop390[o['name']] = {'x': round(u(o['x']), 2), 'y': round(u(o['y']), 2), 'w': round(u(o['w']), 2), 'h': round(u(o['h']), 2),
                              'px_x': round(o['x'], 2), 'px_y': round(o['y'], 2), 'px_w': round(o['w'], 2), 'px_per_src': round(o['w']/16, 2)}
    # props by color（取合并 bbox；台灯杆/罩分别）
    color_map = {
        'fridge': '#d8e3ea', 'chair': '#4a3b52', 'aquarium': '#3f6f8a', 'projector_body': '#6f7488',
        'catbed': '#c47a4f', 'board': '#5f4529', 'rug': '#8a5f4a', 'desk_top': '#8a6a4a',
        'desk_leg': '#6d5238', 'window_glass': '#7ec8ff', 'curtain': '#9d4e4b', 'plant_pot': '#a4643f',
        'keyboard': '#d8d8e0', 'mug': '#ddd6c6', 'papers': '#cfd6e6', 'lamp_shade': '#ffd76e',
        'lamp_pole': '#8a8f9c', 'ceiling_shade': '#4b5271', 'aquarium_frame': '#8a9aa5',
    }
    for name, col in color_map.items():
        b = bbox_by_color(ops, col)
        if b:
            prop390[name] = {'x': round(u(b['x']), 2), 'y': round(u(b['y']), 2), 'w': round(u(b['w']), 2), 'h': round(u(b['h']), 2),
                             'px_bottom': round(b['y']+b['h'], 2), 'u_bottom': round(u(b['y']+b['h']), 2)}
    # clock arc
    arcs = [o for o in ops if o['k'] == 'arc' and o['c'] == '#e8e2d0']
    if arcs:
        a = arcs[0]
        prop390['clock'] = {'cx': round(u(a['x']), 2), 'cy': round(u(a['y']), 2), 'r_u': round(u(a['r']), 2), 'd_u': round(u(a['r'])*2/16, 2)}
    # plant leaves: arcs #4f8f53 → bbox
    leaves = [o for o in ops if o['k'] == 'arc' and o['c'] == '#4f8f53']
    if leaves:
        x0 = min(o['x']-o['r'] for o in leaves); y0 = min(o['y']-o['r'] for o in leaves)
        x1 = max(o['x']+o['r'] for o in leaves); y1 = max(o['y']+o['r'] for o in leaves)
        pot = prop390['plant_pot']
        prop390['plant_total'] = {'x': round(u(x0), 2), 'y': round(u(y0), 2), 'w': round(u(x1-x0), 2), 'h': round(u(pot['y']+pot['h']-y0), 2),
                                  'u_bottom': round(u(pot['y']+pot['h']), 2)}
    report['geo390'] = {'vw': g390['vw'], 'groundY': round(g390['groundY'], 2), 'props_u': prop390}

    # ================= 几何表：1280 装修 =================
    fr1280 = json.load(open(os.path.join(RAW, 'drawcalls-decor-1280.json')))
    g1280 = decode_frame(fr1280, 4, 900)
    prop1280 = {}
    for o in [o for o in g1280['ops'] if o['k'] == 'img']:
        prop1280[o['name']] = {'x': round(u(o['x']), 2), 'y': round(u(o['y']), 2), 'w': round(u(o['w']), 2), 'h': round(u(o['h']), 2),
                               'px_per_src': round(o['w']/16, 2), 'px_x': round(o['x'], 2), 'px_y': round(o['y'], 2)}
    for name in ['fridge', 'chair', 'aquarium', 'projector_body', 'catbed', 'board', 'rug', 'desk_top', 'window_glass', 'lamp_shade']:
        col = color_map[name]
        b = bbox_by_color(g1280['ops'], col)
        if b:
            prop1280[name] = {'x': round(u(b['x']), 2), 'y': round(u(b['y']), 2), 'w': round(u(b['w']), 2), 'h': round(u(b['h']), 2),
                              'u_bottom': round(u(b['y']+b['h']), 2)}
    arb = [o for o in g1280['ops'] if o['k'] == 'arc' and o['c'] == '#e8e2d0']
    if arb:
        prop1280['clock'] = {'cx': round(u(arb[0]['x']), 2), 'cy': round(u(arb[0]['y']), 2), 'd_u': round(arb[0]['r']*2/16, 2)}
    report['geo1280'] = {'vw': g1280['vw'], 'groundY': round(g1280['groundY'], 2), 'props_u': prop1280}

    # ================= 亮度统计（画布区域） =================
    shots = {
        '01-newbie-390.png': {'canvas_y': 131, 'canvas_h': 552},
        '03-decor-390.png': {'canvas_y': 75, 'canvas_h': 625},
        '02-newbie-375.png': {'canvas_y': 131, 'canvas_h': 375},
    }
    stats = {}
    for name, geo in shots.items():
        p = os.path.join(OUT, name)
        if not os.path.exists(p): continue
        im = Image.open(p).convert('RGB')
        box = (0, geo['canvas_y']*2, im.width, (geo['canvas_y']+geo['canvas_h'])*2)
        c = im.crop(box)
        px = list(c.getdata())
        ls = sorted(lum(q) for q in px)
        n = len(ls)
        stats[name] = {'meanL': round(sum(ls)/n, 3), 'medianL': round(ls[n//2], 3), 'p90': round(ls[9*n//10], 3),
                       'pctL_lt_005': round(100*sum(1 for x in ls if x < 0.05)/n, 1),
                       'pctL_lt_010': round(100*sum(1 for x in ls if x < 0.10)/n, 1),
                       'pctL_gt_050': round(100*sum(1 for x in ls if x > 0.50)/n, 1)}
    report['brightness'] = stats

    # ================= 裁切图 =================
    im390 = Image.open(os.path.join(OUT, '03-decor-390.png')).convert('RGB')  # dsf2
    CT = {'x': 0, 'y': 75, 'w': 390, 'h': 625, 'scale': 3}  # canvas css + scale（装饰态）
    def dev(cx, cy, w, h, pad=20):
        # canvas 虚拟 CSS → device（dsf2）
        return ((CT['x']+cx-pad)*2, (CT['y']+cy-pad)*2, (CT['x']+cx+w+pad)*2, (CT['y']+cy+h+pad)*2)
    # 饮水机 (298.8,373) 48x48
    crop(im390, dev(298.8, 373, 48, 48, 34), 3, os.path.join(OUT, '10-cooler-zoom-390.png'))
    # 人物+显示器（147.96,248.2 76.8 / 178.2,269.8 62.4）
    crop(im390, dev(140, 240, 145, 105, 8), 2, os.path.join(OUT, '11-worker-pc-zoom-390.png'))
    # 右侧墙饰（挂钟/鱼缸/投影仪）重叠区: x 60..130u? 虚拟 css x 60..130*3? 这里用 css 坐标 190..380, y 0..300
    crop(im390, ((190)*2, (75+0)*2, (390)*2, (75+300)*2), 2, os.path.join(OUT, '12-wallpile-zoom-390.png'))
    # 地毯与桌腿的间隙: css x 30..350, y 300..560
    crop(im390, ((30)*2, (75+300)*2, (350)*2, (75+560)*2), 2, os.path.join(OUT, '13-rug-gap-390.png'))
    # HUD 溢出
    im390_full = Image.open(os.path.join(OUT, '03-decor-390.png')).convert('RGB')
    crop(im390_full, (0, 0, 780, 150), 2, os.path.join(OUT, '14-hud-zoom-390.png'))

    im375 = Image.open(os.path.join(RAW, 'decor-375.png')).convert('RGB')
    # 375: canvas y=75 css, scale3, 画布 375x448; 右半重叠区 css x 150..375, y 90..420
    crop(im375, (150*2, (75+20)*2, 375*2, (75+340)*2), 2, os.path.join(OUT, '15-shortview-collision-375.png'))

    # 动画接触表
    typing = [Image.open(os.path.join(RAW, f'anim-typing-{i}.png')).convert('RGB') for i in range(5) if os.path.exists(os.path.join(RAW, f'anim-typing-{i}.png'))]
    drink = [Image.open(os.path.join(RAW, f'anim-drink-{i}.png')).convert('RGB') for i in range(6) if os.path.exists(os.path.join(RAW, f'anim-drink-{i}.png'))]
    def sheet(ims, box, label, path, up=3):
        if not ims: return
        tiles = [im.crop(box) for im in ims]
        w = tiles[0].width*up; h = tiles[0].height*up
        out = Image.new('RGB', (w*len(tiles)+8*len(tiles), h+28), (30, 30, 44))
        d = ImageDraw.Draw(out)
        for i, t in enumerate(tiles):
            out.paste(t.resize((w, h), Image.NEAREST), (i*(w+8)+4, 24))
            d.text((i*(w+8)+6, 6), f'{label} #{i}', fill=(255, 224, 130))
        out.save(path)
        return out
    # 人物在 canvas css (147.96,248.2)-224.76,325 → device (295.92, (75+248.2)*2)=646.4 .. 800
    sheet(typing, (280, 630, 470, 812), 'typing', os.path.join(OUT, '16-anim-typing-sheet.png'), 2)
    sheet(drink, (280, 630, 470, 812), 'drink', os.path.join(OUT, '17-anim-drink-sheet.png'), 2)

    # ================= 像素网格（dsf1） =================
    pix = Image.open(os.path.join(RAW, 'pixel-dsf1-390.png')).convert('RGB')
    ppx = pix.load()
    # worker dest: canvas css x=147.96,y=248.2 → page y=75+248.2=323.2, 76.8x76.8
    wx, wy, ws = 147.96, 75+248.2, 76.8
    gridcrop(pix, (wx-4, wy-4, wx+ws+4, wy+ws+4), 6, os.path.join(OUT, '18-pixel-grid-worker.png'), 1)
    run_rows = {}
    for dy in [2, 8, 16, 26, 40, 60]:
        y = int(round(wy))+dy
        rr = runs_row(ppx, y, int(wx)-2, int(wx+ws)+2)
        run_rows[f'y+{dy}'] = [(r['len'], r['color']) for r in rr]
    # 只统计 sprite 内部连续段（排除背景墙色 #3a3f5c 及 16 宽条带白）
    widths = {}
    for k, rr in run_rows.items():
        widths[k] = [w for w, c in rr if c not in ((58, 63, 92), (68, 72, 100), (79, 81, 96))]
    # 饮水机 dest css (298.8,373) 48x48 → page y 448
    cx, cy, cs = 298.8, 75+373, 48
    gridcrop(pix, (cx-2, cy-2, cx+cs+2, cy+cs+2), 6, os.path.join(OUT, '19-pixel-grid-cooler.png'), 1)
    # 像素边缘抗锯齿采样
    aa = {}
    # 地/墙分界：canvas 虚拟 groundY=141.133 → page css y = 75+141.133 = 216.133
    yb = 216.133
    col = []
    for y in range(int(yb)-2, int(yb)+3):
        col.append((y, ppx[50, y]))
    aa['wall_floor_boundary_x50'] = col
    # 桌面顶边：canvas css y = 109.1 → page 184.1
    desk_y = 75+109.1
    aa['desk_top_x200'] = [(y, ppx[200, y]) for y in range(int(desk_y)-2, int(desk_y)+3)]
    # 桌面左边：canvas css x = 37.8*3? 不，draw 里 desk 已在虚拟→css: x=113.4 css
    desk_x = 113.4
    aa['desk_left_y200'] = [(x, ppx[x, 200]) for x in range(int(desk_x)-2, int(desk_x)+3)]
    # 窗玻璃内边：x css = 25.6*3=76.8, y=200
    win_x = 76.8
    aa['window_left_y100'] = [(x, ppx[x, 100]) for x in range(int(win_x)-2, int(win_x)+3)]
    report['pixel'] = {'worker_runs': widths, 'aa': aa,
                       'worker_page_rect': {'x': wx, 'y': wy, 'w': ws, 'px_per_src': ws/16},
                       'cooler_page_rect': {'x': cx, 'y': cy, 'w': cs, 'px_per_src': cs/16}}

    # ================= 文字抗锯齿（canvas 内提示文字） =================
    # hint at virtual (65,161.6) css canvas → x=195, y=484.8 → page y=559.8；实际装修态 hideHint 已隐藏；用新手图
    im_new = Image.open(os.path.join(OUT, '01-newbie-390.png')).convert('RGB')
    # 新手 390: canvas y=131, scale3, 提示文字 v=(65,161.6) css → x=195,y=484.8 → page y=615.8 → device y=1231.6
    c = im_new.crop((280, 1210, 500, 1258))
    colors = c.getcolors(maxcolors=100000) or []
    colors.sort(reverse=True)
    report['textAA'] = {'unique_colors': len(colors), 'top': [(n, col) for n, col in colors[:10]]}
    c.resize((c.width*2, c.height*2), Image.NEAREST).save(os.path.join(OUT, '20-hint-text-zoom.png'))

    # ================= 重叠检测（390） =================
    def rect(name):
        p = prop390.get(name)
        if not p: return None
        if 'x' not in p:
            if 'cx' in p and 'r_u' in p:
                r = p['r_u']
                return (p['cx']-r, p['cy']-r, p['cx']+r, p['cy']+r)
            return None
        return (p['x'], p['y'], p['x']+p['w'], p['y']+p['h'])
    overlaps = []
    def add(a, b, note=''):
        ra, rb = rect(a), rect(b)
        if not ra or not rb: return
        ox = min(ra[2], rb[2])-max(ra[0], rb[0]); oy = min(ra[3], rb[3])-max(ra[1], rb[1])
        if ox > 0.01 and oy > 0.01:
            overlaps.append({'a': a, 'b': b, 'ox_u': round(ox, 2), 'oy_u': round(oy, 2), 'note': note})
    for a, b, _note in [
        ('computer.png', 'worker-3.png', '显示器画在人物之后→盖住脸'),
        ('worker-3.png', 'board', '人物与公告板'),
        ('watercooler.png', 'chair', '饮水机与按摩椅'),
        ('watercooler.png', 'board', '饮水机与公告板'),
        ('projector_body', 'window_glass', '投影仪与窗户'),
        ('projector_body', 'curtain', '投影仪与窗帘'),
        ('aquarium', 'clock', '鱼缸与挂钟'),
        ('aquarium', 'curtain', '鱼缸与窗帘'),
        ('aquarium_frame', 'clock', '鱼缸边框与挂钟'),
        ('chair', 'desk_top', '按摩椅与桌子'),
        ('keyboard', 'computer.png', '手绘键盘与精灵内键盘'),
        ('catbed', 'desk_leg', '猫窝与桌腿'),
        ('rug', 'desk_leg', '地毯与桌腿'),
        ('lamp_pole', 'desk_top', '台灯与桌面'),
        ('window_glass', 'desk_top', '窗户与桌子'),
        ('plant_total', 'fridge', '绿植与冰箱'),
    ]:
        add(a, b, _note)
    report['overlaps390'] = overlaps
    # 落地检查（bottom vs groundY=141.13）
    gy = 141.133
    floor = {}
    for name, p in prop390.items():
        if 'u_bottom' in p:
            floor[name] = round(p['u_bottom']*16-gy, 2)
        elif 'y' in p and 'h' in p and name not in ('clock', 'plant_total'):
            floor[name] = round((p['y']+p['h'])*16-gy, 2)
    report['floorDelta390'] = floor

    json.dump(report, open(os.path.join(RAW, 'metrics.json'), 'w'), ensure_ascii=False, indent=2)
    print(json.dumps({k: report[k] for k in ['geo390', 'brightness', 'pixel', 'textAA', 'overlaps390', 'floorDelta390']}, ensure_ascii=False, indent=1)[:12000])
    print('--- geo1280 ---')
    print(json.dumps(report['geo1280'], ensure_ascii=False, indent=1)[:6000])

main()