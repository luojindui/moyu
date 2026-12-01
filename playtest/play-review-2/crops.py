#!/usr/bin/env python3
# NEAREST 4–8× 放大裁切（v1.0.6 第二轮复审）
# 源：全页截图（dsf=2，canvas 与设备像素 1:1）与纯 canvas 截图（dpr=2）
import json, os
from PIL import Image

BASE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(BASE, "evidence.json")))
M = json.load(open(os.path.join(BASE, "metrics.json")))
OUT = os.path.join(BASE, "crops")
os.makedirs(OUT, exist_ok=True)
INDEX = {}

def css_rect(vp):
    """返回 (stage_page_x, stage_page_y, dpr=2)"""
    g = D["geometry"][vp]
    return g["canvasRect"]["x"], g["canvasRect"]["y"]

def crop(name, src, rect_css, scale, note, page="canvas", vp=None):
    """rect_css: (x,y,w,h) —— page 坐标系（全页截图）或画布内坐标（canvas 截图）"""
    img = Image.open(src)
    if page == "page":
        x, y, w, h = rect_css
        sx = sy = 2.0  # dsf=2
    else:
        x, y, w, h = rect_css
        sx = sy = 2.0  # canvas 设备像素 = CSS×2
    box = (int(round(x*sx)), int(round(y*sy)), int(round((x+w)*sx)), int(round((y+h)*sy)))
    box = (max(0,box[0]), max(0,box[1]), min(img.width,box[2]), min(img.height,box[3]))
    c = img.crop(box)
    up = c.resize((c.width*scale, c.height*scale), Image.NEAREST)
    path = os.path.join(OUT, name)
    up.save(path)
    INDEX[name] = {"src": os.path.basename(src), "crop_device_px": list(box), "nearest_scale": scale,
                   "out_px": [up.width, up.height], "note": note}
    return path

S = lambda name: os.path.join(BASE, "shots", name) if not name.startswith("A0") and not name.startswith("B0") and not name.startswith("C0") and not name.startswith("D0") and not name.startswith("E0") and not name.startswith("A1") else os.path.join(BASE, name)

shot = lambda n: os.path.join(BASE, n)
canv = lambda vp: D["canvas"][vp]["file"]

# ============ 390 ============
crop("z1-390-worker-desk.png", canv("390"), (138, 238, 100, 108), 6,
     "① 人物与桌沿交界：脚是否露出（6×，纯 canvas）")
crop("z2-390-face-monitor.png", canv("390"), (190, 255, 86, 76), 8,
     "② 显示器与人脸：眼睛最右 vs 显示器不透明左缘（8×）")
crop("z3-390-board-note.png", canv("390"), (192, 194, 128, 90), 8,
     "③ 公告板便签：文字是否溢出便签 / 板框（8×）")
crop("z4-390-wall-clock-projector.png", canv("390"), (250, 0, 140, 140), 6,
     "③ 挂钟/投影仪交界（6×）")
crop("z5-390-aquarium-curtain.png", canv("390"), (290, 108, 100, 110), 8,
     "③ 鱼缸与左/右窗帘、窗玻璃是否互压（8×）")
crop("z6-390-cooler-fabs.png", shot("A10-main-decorated-390.png"), (268, 396, 122, 168), 5,
     "④ 饮水机底边贴地 + 被 🎮 FAB 压住多少（5×，含 DOM）")
crop("z7-390-fridge-plant.png", canv("390"), (0, 280, 130, 145), 6,
     "③④ 冰箱/绿植：互穿 + 底边贴地（6×）")
crop("z8-390-floorline-left.png", canv("390"), (0, 388, 195, 82), 4,
     "④ 地面线左半：冰箱/绿植/桌腿/地毯底边（4×）")
crop("z9-390-floorline-right.png", canv("390"), (195, 388, 195, 82), 4,
     "④ 地面线右半：猫窝/饮水机/桌腿底边（4×）")
crop("z10-390-catbed.png", canv("390"), (168, 358, 112, 70), 8,
     "④ 猫窝：底边是否贴地 + 辨识度（8×）")
crop("z11-390-desk-lamp.png", canv("390"), (100, 236, 70, 108), 8,
     "④ 台灯：灯杆底 vs 桌面（8×）")
crop("z12-390-mug-keyboard.png", canv("390"), (232, 288, 52, 44), 8,
     "⑦ 马克杯压键盘（8×）")
crop("z13-390-fabs-badges.png", shot("A10-main-decorated-390.png"), (322, 440, 68, 230), 4,
     "② 精力/天赋双角标位置与文本完整（4×，含 DOM）")
crop("z14-390-tap-combo.png", shot("A02-main-tap-combo-390.png"), (110, 330, 260, 140), 5,
     "飘字可读性：连点合并「连点×20 +1」（4×）")
crop("z15-390-worker-head-chair.png", canv("390"), (130, 230, 120, 100), 6,
     "人物头部 vs 按摩椅头枕/显示器（6×）")

# ============ 375 ============
crop("z1-375-lamp-window.png", canv("375"), (196, 120, 110, 92), 8,
     "③ 台灯灯罩 vs 右窗帘/窗玻璃（8×，本轮仍相交 31×16px）")
crop("z2-375-worker-desk.png", canv("375"), (128, 138, 108, 105), 6,
     "① 人物与桌沿（6×）")
crop("z3-375-floorline-left.png", canv("375"), (0, 290, 188, 60), 4,
     "④ 地面线左半（4×）")
crop("z4-375-floorline-right.png", canv("375"), (188, 290, 187, 60), 4,
     "④ 地面线右半 + 饮水机底边（4×）")
crop("z5-375-cooler-fabs.png", shot("B01-main-375.png"), (250, 250, 125, 180), 5,
     "④ 饮水机被 🎮/👥 FAB 压住（5×，含 DOM）")
crop("z6-375-wall-clock.png", canv("375"), (228, 30, 147, 120), 4,
     "③ 矮墙只留挂钟（4×）")

# ============ 1280 ============
crop("z1-1280-worker-desk.png", canv("1280"), (360, 140, 220, 150), 4,
     "① 人物与桌沿（4×）")
crop("z2-1280-wall-right.png", canv("1280"), (690, 0, 210, 210), 4,
     "③ 矮墙墙饰（只留挂钟）+ 右侧空墙（4×）")
crop("z3-1280-fridge-plant.png", canv("1280"), (0, 275, 190, 125), 5,
     "③④ 冰箱/绿植（5×）")
crop("z4-1280-floorline-left.png", canv("1280"), (0, 350, 450, 82), 4,
     "④ 地面线左半（4×）")
crop("z5-1280-floorline-right.png", canv("1280"), (450, 350, 450, 82), 4,
     "④ 地面线右半（4×）")
crop("z6-1280-cooler-fabs.png", shot("C01-main-1280.png"), (1000, 320, 280, 220), 4,
     "④ 饮水机与 FAB 列（4×，含 DOM）")

# ============ 面板/线上 ============
crop("z1-boss-choice-panel.png", shot("A11-panel-boss-choice-390.png"), (14, 400, 362, 260), 2,
     "老板 3 选项按钮 332.8×48 + 倒计时条（2×）")
crop("z2-boss-result.png", shot("A12-panel-boss-result-390.png"), (14, 400, 362, 260), 2,
     "老板结算台词「王总：屏幕挺干净啊。+90」（2×）")
crop("z3-welcome-panel.png", shot("A16-panel-welcome-390.png"), (14, 180, 362, 420), 2,
     "欢迎回来面板（2×）")
crop("z4-cards-panel.png", shot("A03-panel-cards-390.png"), (14, 60, 362, 620), 2,
     "今日摸鱼卡（2×）")
crop("z5-team-decor-all8.png", shot("A08-panel-team-decor-all8-390.png"), (14, 56, 362, 720), 2,
     "工位家具 8/8（2×）")
crop("z6-arcade-panel.png", shot("A05-panel-arcade-390.png"), (14, 60, 362, 620), 2,
     "摸鱼站面板（2×）")
crop("z7-journal-1280.png", shot("C02-panel-journal-1280.png"), (190, 60, 900, 500), 2,
     "1280 日报与图鉴（2×）")

json.dump(INDEX, open(os.path.join(BASE, "crops.json"), "w"), ensure_ascii=False, indent=1)
print("生成裁切", len(INDEX), "张 →", OUT)
for k in INDEX:
    print(" ", k, INDEX[k]["nearest_scale"], "×", INDEX[k]["out_px"])