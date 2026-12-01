#!/usr/bin/env python3
# 指定区域放大（NEAREST），用于"用眼睛看"的逐项细节复核
from PIL import Image
import os, json
DIR=os.path.dirname(os.path.abspath(__file__))
def crop(src, dsf, css_rect, zoom, out, max_w=1400):
    im=Image.open(os.path.join(DIR,src)).convert("RGB")
    x,y,w,h=[round(v) for v in css_rect]
    x*=dsf; y*=dsf; w*=dsf; h*=dsf
    x=max(0,min(x,im.width-2)); y=max(0,min(y,im.height-2))
    w=min(w,im.width-x); h=min(h,im.height-y)
    c=im.crop((x,y,x+w,y+h))
    f=max(1,int(round(zoom/dsf)))
    if c.width*f>max_w: f=max(1,int(max_w/c.width))
    o=c.resize((c.width*f,c.height*f),Image.NEAREST)
    o.save(os.path.join(DIR,out))
    print(f"{out} {o.width}x{o.height} net {dsf*f}x CSS")
    return out

jobs=[
 # 390 装修后
 ("A10-main-decorated-390.png",2,(100,285,190,130),5,"z2-390-person-desk.png"),
 ("A10-main-decorated-390.png",2,(100,360,190,115),5,"z2-390-desk-under.png"),
 ("A10-main-decorated-390.png",2,(140,300,140,100),6,"z2-390-face-monitor.png"),
 ("A10-main-decorated-390.png",2,(105,280,85,105),6,"z2-390-lamp.png"),
 ("A10-main-decorated-390.png",2,(275,355,105,125),5,"z2-390-cooler.png"),
 ("A10-main-decorated-390.png",2,(185,140,205,290),3,"z2-390-wall-right.png"),
 ("A10-main-decorated-390.png",2,(0,325,95,155),5,"z2-390-fridge-plant.png"),
 ("A10-main-decorated-390.png",2,(0,425,390,70),4,"z2-390-floorline.png"),
 ("A10-main-decorated-390.png",2,(318,415,72,275),4,"z2-390-fabs.png"),
 ("A10-main-decorated-390.png",2,(0,75,390,300),2.5,"z2-390-wall-full.png"),
 ("A10-main-decorated-390.png",2,(0,0,390,80),4,"z2-390-hud.png"),
 ("A10-main-decorated-390.png",2,(0,655,390,200),3,"z2-390-shop.png"),
 # 首屏（新手，含飘字/商店）
 ("A01-main-newbie-390.png",2,(0,120,390,560),1.6,"z2-390-newbie-full.png"),
 ("A02-main-tap-combo-390.png",2,(60,90,280,420),2.5,"z2-390-combo.png"),
 ("A02-main-tap-combo-390.png",2,(0,0,390,80),4,"z2-390-combo-hud.png"),
 # 375
 ("B01-main-375.png",2,(95,155,190,125),4,"z2-375-person-desk.png"),
 ("B01-main-375.png",2,(0,55,375,240),2.5,"z2-375-wall-full.png"),
 ("B01-main-375.png",2,(255,235,120,130),5,"z2-375-cooler.png"),
 ("B01-main-375.png",2,(0,310,375,70),4,"z2-375-floorline.png"),
 ("B01-main-375.png",2,(300,270,75,240),4,"z2-375-fabs.png"),
 # 1280
 ("C01-main-1280.png",2,(510,180,270,180),3,"z2-1280-person-desk.png"),
 ("C01-main-1280.png",2,(190,75,900,310),1.6,"z2-1280-wall-full.png"),
 ("C01-main-1280.png",2,(920,280,160,150),4,"z2-1280-cooler.png"),
 ("C01-main-1280.png",2,(190,400,900,60),2,"z2-1280-floorline.png"),
 ("C01-main-1280.png",2,(1020,380,80,270),4,"z2-1280-fabs.png"),
 ("C01-main-1280.png",2,(190,655,900,145),2,"z2-1280-hud-shop.png"),
 # dsf=1 像素（390）
 ("D01-pixel-390-dsf1.png",1,(138,300,120,105),8,"z2-pixel-390-worker.png"),
 ("D01-pixel-390-dsf1.png",1,(278,375,105,100),8,"z2-pixel-390-cooler.png"),
 ("D01-pixel-390-dsf1.png",1,(105,360,90,50),8,"z2-pixel-390-deskedge.png"),
 ("D01-pixel-390-dsf1.png",1,(0,440,390,40),4,"z2-pixel-390-floorline.png"),
 # dsf=1 像素（1280）
 ("D02-pixel-1280-dsf1.png",1,(565,205,130,115),8,"z2-pixel-1280-worker.png"),
]
for j in jobs:
    try: crop(*j)
    except Exception as e: print("FAIL",j[:2],e)
