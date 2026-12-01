#!/usr/bin/env python3
# 细节量化：精灵不透明像素与遮挡 / 便签文字溢出 / FAB 角标重叠 / 面板与按钮尺寸
import json, os
from PIL import Image
DIR=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.abspath(os.path.join(DIR,'..','..'))
SPR=os.path.join(ROOT,'public','assets','sprites')
EV=json.load(open(os.path.join(DIR,'evidence.json')))
OUT={}
def sheet(n): return Image.open(os.path.join(SPR,n)).convert('RGBA')
def frame(sh,col,row,f=16): return sh.crop((col*f,row*f,(col+1)*f,(row+1)*f))
def opaque_bbox(fr):
    px=fr.load(); xs=[]; ys=[]
    for y in range(fr.height):
        for x in range(fr.width):
            if px[x,y][3]>200: xs.append(x); ys.append(y)
    if not xs: return None
    return {"c0":min(xs),"r0":min(ys),"c1":max(xs),"r1":max(ys)}
def frame_to_page(rect, k, bbox):
    x,y,w,h=rect['x'],rect['y'],rect['w'],rect['h']
    return {"x":round(x+bbox['c0']*k,1),"y":round(y+bbox['r0']*k,1),
            "x1":round(x+(bbox['c1']+1)*k,1),"y1":round(y+(bbox['r1']+1)*k,1)}
def inter(a,b):
    w=min(a['x1'],b['x1'])-max(a['x'],b['x']); h=min(a['y1'],b['y1'])-max(a['y'],b['y'])
    return {"w":round(w,1),"h":round(h,1),"area":round(max(0,w)*max(0,h),1),"positive":w>0.5 and h>0.5}

# ---------- 1) 人物 vs 显示器：谁挡谁（用源精灵不透明 bbox 而非外框） ----------
g=EV['geo']['v390_dsf1']
k=g['u']//16 if g.get('u') else 3   # CSS px / 源像素 (80/16=5)
# worker: best match 之前测得 worker-1 row2 col3；这里用 alpha bbox 而非帧内容
wk_sheet=sheet('worker-1.png'); wk=frame(wk_sheet,3,2)
wk_bb=opaque_bbox(wk); wk_pg=frame_to_page(g['worker'], g['worker']['w']//16, wk_bb)
pc_sheet=sheet('computer.png'); pc=frame(pc_sheet,2,0)
pc_bb=opaque_bbox(pc); pc_pg=frame_to_page(g['pc'], g['pc']['w']//16, pc_bb)
# 眼睛（纯白像素）
white=[]
for y in range(16):
    for x in range(16):
        r,gg,b,a=wk.getpixel((x,y))
        if a>200 and r>235 and gg>235 and b>235: white.append((x,y))
eye_bb={"c0":min(p[0] for p in white),"r0":min(p[1] for p in white),"c1":max(p[0] for p in white),"r1":max(p[1] for p in white)}
eye_pg=frame_to_page(g['worker'], g['worker']['w']//16, eye_bb)
OUT['monitor_face']={
 "workerRect":g['worker'],"pcRect":g['pc'],
 "workerOpaqueBBox_page":wk_pg,"monitorOpaqueBBox_page":pc_pg,
 "eyeBBox_page":eye_pg,
 "monitorOpaque_vs_workerOpaque":inter(wk_pg,pc_pg),
 "monitorOpaque_vs_eyes":inter(eye_pg,pc_pg),
 "verdict": "显示器不透明像素没盖到眼睛" if not inter(eye_pg,pc_pg)['positive'] else "显示器盖到眼睛",
}
# 人物底边 vs 桌板（描边外层也要算）
desk=g['desk']; desk_outline_top = desk['y']-round(0.06*g['u'])
board_bottom = desk['y']+desk['h']
vis=[r for r in range(16) if g['worker']['y']+r*(g['worker']['w']//16) < g['worker']['y']+g['worker']['h'] and g['worker']['y']+r*(g['worker']['w']//16)+0 >= board_bottom-0.01]
rows=[]
for r in range(12,16):
    colors={}
    for x in range(16):
        c=wk.getpixel((x,r))
        if c[3]>200: colors[c[:3]]=colors.get(c[:3],0)+1
    rows.append({"row":r,"topPage":round(g['worker']['y']+r*(g['worker']['w']//16),1),"colors":{str(kk):vv for kk,vv in sorted(colors.items(),key=lambda t:-t[1])[:3]}})
OUT['seat_rows']={
 "workerRect":g['worker'],"deskRect":desk,"boardBottom":board_bottom,"deskOutlineTop":desk_outline_top,
 "workerBottom":g['worker']['y']+g['worker']['h'],
 "visibleBelowBoardCss":round(g['worker']['y']+g['worker']['h']-board_bottom,1),
 "visibleBelowBoardU":round((g['worker']['y']+g['worker']['h']-board_bottom)/g['u'],3),
 "bottomRows":rows,
}
# ---------- 2) 便签文字溢出 ----------
im=Image.open(os.path.join(DIR,'D01-pixel-390-dsf1.png')).convert('RGB')
# 文本色 #3a3020=(58,48,32)；在 board 附近找
def isdark(c): return abs(c[0]-58)<26 and abs(c[1]-48)<26 and abs(c[2]-32)<26
pts=[]
for y in range(250,340):
    for x in range(200,390):
        if isdark(im.getpixel((x,y))): pts.append((x,y))
if pts:
    bb={"x":min(p[0] for p in pts),"y":min(p[1] for p in pts),"x1":max(p[0] for p in pts)+1,"y1":max(p[1] for p in pts)+1}
    board=g['board']
    OUT['board_note']={"textBBox":bb,"boardRect":board,
        "textOverflowRightPx":round(bb['x1']-(board['x']+board['w']),1),
        "textStartOffsetFromBoardRight":round(bb['x1']-bb['x'],1),
        "boardRight":board['x']+board['w'],"verdict":"文字溢出公告板右缘" if bb['x1']>board['x']+board['w'] else "未溢出"}
# 文本色 vs 墙色对比度（WCAG）
def lum(c):
    def f(v):
        v/=255; return v/12.92 if v<=0.03928 else ((v+0.055)/1.055)**2.4
    return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2])
text=(58,48,32); wall=(69,76,110)
L1,L2=lum(text),lum(wall)
OUT['board_note']['contrastVsWall']=round((max(L1,L2)+0.05)/(min(L1,L2)+0.05),2)
# ---------- 3) FAB 角标重叠（A10 截图，队按钮区域） ----------
a10=Image.open(os.path.join(DIR,'A10-main-decorated-390.png')).convert('RGB')
def color_pixels(im, region, target, tol=10, dsf=2):
    x0,y0,x1,y1=[int(v*dsf) for v in region]
    pts=[]
    for y in range(y0,y1):
        for x in range(x0,x1):
            c=im.getpixel((x,y))
            if all(abs(c[i]-target[i])<=tol for i in range(3)): pts.append((x,y))
    if not pts: return None
    return {"x":min(p[0] for p in pts)/dsf,"y":min(p[1] for p in pts)/dsf,
            "x1":(max(p[0] for p in pts)+1)/dsf,"y1":(max(p[1] for p in pts)+1)/dsf,
            "n":len(pts)}
green=color_pixels(a10,(320,470,390,530),(139,226,139))
yellow=color_pixels(a10,(320,470,390,530),(255,215,110))
team=EV['ui']['v390_afterBuy'] if False else None
# 从截图中直接读 FAB 位置（步骤：按钮外框 #55557a 边框圆）
OUT['fab_badges']={"greenEnergy":green,"yellowTalent":yellow,
  "overlap":(inter(green,yellow) if green and yellow else None),
  "note":"A10 截图 390×844 dsf=2，区域 x320-390 y470-530"}
# ---------- 4) 面板/按钮尺寸（来自 evidence 实测） ----------
ui=EV['ui']
OUT['sizes']={
 "fab_390": [{k:f[k] for k in ('id','w','h','radius','fontSize')} for f in ui['v390_newbie']['fabs']],
 "fab_375": [{k:f[k] for k in ('id','w','h','radius')} for f in ui['v375']['fabs']],
 "fab_1280": [{k:f[k] for k in ('id','w','h','radius')} for f in ui['v1280']['fabs']],
 "cards_skip": EV['play'].get('cardsInfo',{}).get('skipRect'),
 "boss_opts": [o['rect'] for o in EV['boss']['choice']['opts']],
 "boss_box": EV['boss']['choice']['box'],
 "panels_ms": {k:{kk:v[kk] for kk in v if kk.endswith('Ms')} for k,v in EV['panels'].items()},
 "close_btn_arcade": EV['panels']['arcade']['closeBtn'],
 "shop_card_heights": {k: v.get('cardHeightSet') for k,v in ui.items() if isinstance(v,dict)},
 "hud_combo": EV['play'].get('hudDuringCombo'),
 "canvas_each": {k:v.get('canvas') for k,v in ui.items() if isinstance(v,dict) and 'canvas' in v},
}
# ---------- 5) 墙饰距离/重叠（375、1280） ----------
def box(r): return {"x":r['x'],"y":r['y'],"x1":r['x']+r['w'],"y1":r['y']+r['h']}
wall={}
for tag in ['v390_newbie','v375','v1280']:
    gg=EV['geo'][tag]
    items={k:gg.get(k) for k in ['windowGlass','clock','aquarium','board','projector','lamp']}
    pairs={}
    keys=[k for k,v in items.items() if v]
    for i in range(len(keys)):
        for j in range(i+1,len(keys)):
            a=box(items[keys[i]]); b=box(items[keys[j]])
            pairs[f"{keys[i]}-{keys[j]}"]=inter(a,b)
    wall[tag]={"items":items,"overlaps":pairs}
OUT['wall_decor']=wall
# ---------- 6) 人物/道具底边 ----------
OUT['bottoms']={tag:{k:EV['geo'][tag].get(k) for k in
   ['workerBottomBelowDeskBoardU','coolerBottomAboveGroundU','fridgeBottomVsGroundU','catbedBottomVsGroundU','plantBottomVsGroundU','contactShadowCount']}
   for tag in ['v390_newbie','v375','v1280']}
json.dump(OUT, open(os.path.join(DIR,'metrics2.json'),'w'), ensure_ascii=False, indent=1)
print(json.dumps(OUT,ensure_ascii=False,indent=1)[:6500])
