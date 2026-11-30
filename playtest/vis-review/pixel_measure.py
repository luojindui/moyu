# 像素网格 / 抗锯齿 精确量测
import json, os, math
from PIL import Image, ImageDraw

BASE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(BASE, 'raw')
OUT = BASE
CANVAS_TOP = 131  # 新手态 canvas 顶部 CSS y（本截图）
SCALE = 3        # 390 宽

pix = Image.open(os.path.join(RAW, 'pixel-dsf1-390.png')).convert('RGB')
px = pix.load()

# ---------- 1) 精灵缩放像素宽度模式 ----------
def pattern(x0, per_src, n=16):
    bounds = [x0 + i*per_src for i in range(n+1)]
    widths = []
    for i in range(n):
        a, b = bounds[i], bounds[i+1]
        # 覆盖的整像素列数：ceil(b)-floor(a)
        widths.append(int(math.ceil(b) - math.floor(a)))
    return widths

print('== 390 宽 (scale=3, dsf=1 CSS px) ==')
for name, x0, size in [('人物', 147.96, 76.8), ('显示器', 178.2, 62.4), ('饮水机', 298.8, 48.0)]:
    per = size/16
    w = pattern(x0, per)
    print(f'{name}: dest={size:.1f}px 每源像素={per:.2f}px 起点x={x0} -> 源像素列宽={w} (min {min(w)}, max {max(w)})')

print('\n== 1280 宽 (scale=4) ==')
for name, x0, size in [('人物', 387.28, 102.4), ('显示器', 427.6, 83.2), ('饮水机', 778.4, 64.0)]:
    per = size/16
    w = pattern(x0, per)
    print(f'{name}: dest={size:.1f}px 每源像素={per:.2f}px 起点x={x0} -> 列宽={w} (min {min(w)}, max {max(w)})')

# dsf=2 手机实际设备像素
print('\n== 390 宽 dsf=2 (真实手机设备像素) ==')
for name, x0, size in [('人物', 147.96, 76.8), ('显示器', 178.2, 62.4), ('饮水机', 298.8, 48.0)]:
    per = size*2/16
    w = pattern(x0*2, per)
    print(f'{name}: 设备像素 dest={size*2:.1f}px 每源像素={per:.2f} -> 列宽={w}')

# ---------- 2) 用实际截图验证：人物精灵内颜色跳变位置 ----------
wx = 147.96 + CANVAS_TOP*0
wy = CANVAS_TOP + 175.2
print(f'\n人物精灵页面坐标: x={wx}, y={wy}, 尺寸 76.8x76.8')

def row_transitions(y, x0, x1):
    out = []
    prev = px[int(x0), y]
    for x in range(int(x0)+1, int(x1)):
        c = px[x, y]
        if c != prev:
            out.append((x, prev, c))
            prev = c
    return out

# 找一行包含大量细节的行：源第5行（眼睛区域）= y0+ (5.5/16)*76.8 ≈ y0+26.4
for src_row in (4, 5, 6, 11):
    y = int(round(wy + (src_row+0.5)*76.8/16))
    tr = row_transitions(y, wx-1, wx+77.8)
    deltas = [tr[i+1][0]-tr[i][0] for i in range(len(tr)-1)]
    print(f'源行{src_row} (y={y}): 跳变数={len(tr)} 相邻跳变间距={deltas[:24]}')
    print('   颜色序列:', [tr[i][2] for i in range(min(12, len(tr)))])

# ---------- 3) 抗锯齿采样（页面坐标 = canvasTop + 虚拟*scale） ----------
def v2page(vx, vy):
    return (vx*SCALE, CANVAS_TOP + vy*SCALE)

samples = {}
# 墙/地板分界 groundY=141.133
gy = 116.8
col = []
for dy in range(-3, 4):
    yy = int(round(CANVAS_TOP + gy*SCALE)) + dy
    col.append((yy, px[50, yy]))
samples['墙/地板分界 (虚拟y=141.13, x=50)'] = col
# 桌面上边 虚拟 y=109.1, x 200
dy0 = 84.8
col = []
for d in range(-3, 4):
    yy = int(round(CANVAS_TOP + dy0*SCALE)) + d
    col.append((yy, px[200, yy]))
samples['桌面上边 (虚拟y=109.1, x=200)'] = col
# 桌子左边 虚拟 x=37.8, y=420
dx0 = 37.8
row = []
for d in range(-3, 4):
    xx = int(round(dx0*SCALE)) + d
    row.append((xx, px[xx, 395]))
samples['桌子左边 (虚拟x=37.8, y=420)'] = row
# 窗户玻璃左边 虚拟 x=25.6, y=160
dx0 = 25.6
row = []
for d in range(-3, 4):
    xx = int(round(dx0*SCALE)) + d
    row.append((xx, px[xx, 250]))
samples['窗玻璃左边 (虚拟x=25.6, y=160)'] = row
# 公告板左边 虚拟 x=67.6, y=300
dx0 = 67.6
row = []
for d in range(-3, 4):
    xx = int(round(dx0*SCALE)) + d
    row.append((xx, px[xx, 300]))
samples['公告板左边 (虚拟x=67.6, y=300)'] = row

for k, v in samples.items():
    print(f'\n{k}:')
    for a, b in v:
        print(f'   {a}: {b}')

# 是否出现"中间色"（抗锯齿证据）
def is_aa(seq):
    # 相邻两个纯色之间有既不属于前也不属于后的颜色
    return len(set(c for _, c in seq)) > 2
print('\n抗锯齿判定:', {k: is_aa(v) for k, v in samples.items()})

# ---------- 4) 放大图（用于报告） ----------
def crop(im, box, up, path):
    c = im.crop(box).resize(((box[2]-box[0])*up, (box[3]-box[1])*up), Image.NEAREST)
    c.save(path); return c

def grid(im, box, up, path, cellpx):
    c = im.crop(box).resize(((box[2]-box[0])*up, (box[3]-box[1])*up), Image.NEAREST)
    d = ImageDraw.Draw(c)
    for i in range(0, c.width, int(cellpx*up)):
        d.line([(i, 0), (i, c.height)], fill=(255, 0, 180), width=1)
    for j in range(0, c.height, int(cellpx*up)):
        d.line([(0, j), (c.width, j)], fill=(255, 0, 180), width=1)
    c.save(path); return c

# 人物放大 + 源像素网格线（每 4.8px）
grid(pix, (int(wx)-3, int(wy)-3, int(wx+76.8)+3, int(wy+76.8)+3), 6, os.path.join(OUT, '18-pixel-grid-worker.png'), 4.8)
crop(pix, (int(wx)-3, int(wy)-3, int(wx+76.8)+3, int(wy+76.8)+3), 6, os.path.join(OUT, '18b-worker-raw.png'))
# 饮水机
cx, cy = 298.8, CANVAS_TOP+300.0
crop(pix, (int(cx)-2, int(cy)-2, int(cx+48)+2, int(cy+48)+2), 8, os.path.join(OUT, '19-pixel-grid-cooler.png'))
# 抗锯齿边缘条带
crop(pix, (40, int(CANVAS_TOP+gy*SCALE)-6, 160, int(CANVAS_TOP+gy*SCALE)+7), 8, os.path.join(OUT, '21-aa-wallfloor.png'))
crop(pix, (100, int(CANVAS_TOP+84.8*SCALE)-8, 280, int(CANVAS_TOP+84.8*SCALE)+9), 6, os.path.join(OUT, '22-aa-deskedge.png'))
print('\n裁切图已生成')

# 汇总 json
json.dump({
    'patterns390': {n: pattern(x0, s/16) for n, x0, s in [('worker', 147.96, 76.8), ('computer', 178.2, 62.4), ('cooler', 298.8, 48.0)]},
    'patterns1280': {n: pattern(x0, s/16) for n, x0, s in [('worker', 387.28, 102.4), ('computer', 427.6, 83.2), ('cooler', 778.4, 64.0)]},
    'aa': {k: [[a, b] for a, b in v] for k, v in samples.items()},
}, open(os.path.join(RAW, 'pixel_metrics.json'), 'w'), ensure_ascii=False, indent=1)