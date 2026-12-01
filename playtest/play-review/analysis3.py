#!/usr/bin/env python3
# 硬边判定：扫描线做"邻接混色"检测（1px 中间色），并输出像素块整数倍证据
import json,os
from PIL import Image
DIR=os.path.dirname(os.path.abspath(__file__))
OUT={}
def px(im,x,y): return im.getpixel((x,y))
def rle_scan(im,pt,vec,n_before,n_after):
    cols=[]
    for i in range(-n_before,n_after+1):
        cols.append(px(im,int(round(pt[0]+vec[0]*i)),int(round(pt[1]+vec[1]*i))))
    runs=[]
    for c in cols:
        if runs and runs[-1][0]==c: runs[-1][1]+=1
        else: runs.append([c,1])
    return cols,runs
def near(a,b,tol=2): return all(abs(a[i]-b[i])<=tol for i in range(3))
def blend_between(c,a,b,tol=2):
    if near(c,a,tol) or near(c,b,tol): return False
    ok=True
    for i in range(3):
        lo,hi=min(a[i],b[i]),max(a[i],b[i])
        if not (lo+2 <= c[i] <= hi-2): ok=False;break
    return ok
def aa_verdict(runs):
    # 找长度 1 的 run，其前后 run 颜色不同，且该色是两者之间的混合色 => 抗锯齿过渡像素
    bad=[]
    for i in range(1,len(runs)-1):
        c,n=runs[i]
        if n==1:
            a=runs[i-1][0]; b=runs[i+1][0]
            if a!=b and blend_between(c,a,b):
                bad.append({"color":c,"between":[a,b]})
    return {"runs":[{"c":r[0],"n":r[1]} for r in runs],"blendPixels":bad,"aa":len(bad)>0}

im=Image.open(os.path.join(DIR,'D01-pixel-390-dsf1.png')).convert('RGB')
ev=json.load(open(os.path.join(DIR,'evidence.json')))
g=ev['geo']['v390_dsf1']
desk=g['desk']; fridge=g['fridge']; cooler=g['cooler']; clock=g['clock']
checks={
 "deskRightEdge":{"pt":[desk['x']+desk['w'],desk['y']+desk['h']*0.6],"vec":[1,0],"n":5},
 "deskTopEdge":{"pt":[desk['x']+desk['w']-8,desk['y']],"vec":[0,1],"n":5},
 "fridgeLeftEdge":{"pt":[fridge['x'],fridge['y']+fridge['h']*0.4],"vec":[1,0],"n":4},
 "fridgeTopEdge":{"pt":[fridge['x']+fridge['w']*0.5,fridge['y']],"vec":[0,1],"n":4},
 "clockLeftEdge":{"pt":[clock['x'],clock['y']+clock['h']/2],"vec":[1,0],"n":4},
}
for name,cfg in checks.items():
    cols,runs=rle_scan(im,cfg['pt'],cfg['vec'],cfg['n'],cfg['n'])
    v=aa_verdict(runs); v['colors']=cols; v['pt']=cfg['pt'];v['vec']=cfg['vec']
    OUT[name]=v
# 精灵像素块：工人区域列游程应全是 5 的倍数（dsf=1，k=5）
w=g['worker']
from collections import Counter
runs_len=Counter()
for y in range(int(w['y']+6), int(w['y']+60)):
    row=[px(im,x,y) for x in range(int(w['x']),int(w['x']+w['w']))]
    i=0
    while i<len(row):
        j=i
        while j+1<len(row) and row[j+1]==row[i]: j+=1
        runs_len[j-i+1]+=1
        i=j+1
OUT['workerHorizontalRuns']={"k":5,"runLengthHistogram":dict(sorted(runs_len.items())[:14]),
  "multiplesOf5": sum(v for k,v in runs_len.items() if k%5==0), "total": sum(runs_len.values())}
# 全场景 4 个直边的混色统计
OUT['summary']={k:(v.get('aa')) for k,v in OUT.items() if isinstance(v,dict) and 'aa' in v}
json.dump(OUT,open(os.path.join(DIR,'metrics3.json'),'w'),ensure_ascii=False,indent=1)
print(json.dumps(OUT,ensure_ascii=False,indent=1)[:4000])
