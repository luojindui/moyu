# v1.0.7 修复复验报告（真实点击 · 7 项仍未修清单）

> 基线：`2607899`（v1.0.6 + docs），本轮改动基于它；**未 git commit / 未 push / 未部署**。
> 环境：dev `http://127.0.0.1:5173/`，页面内「关于」= **v1.0.7 · 2026-11-27**。
> 方式：Chrome headless + CDP **真实输入事件**（`Input.dispatchMouseEvent`：18 次点击 + 2 次滚轮，**0 次 DOM `.click()`**）；每张场景截图前 `shotClean` 断言 6 个模态（#cards/#team/#journal/#arcade/#welcome/#boss-choice）全 hidden；面板图断言"仅目标面板可见"。
> 收尾：`ps -axo command | grep "[c]hrome-probe" | wc -l` = **0**。
> 证据：`playtest/play-review-fix/`（`verify.mjs` / `analyze.py` / `crops.py` / `evidence.json` / `metrics-fix.json` / `before/` 修复前裁切 / 28 张 PNG，其中 9 张 before/after 并排对照）

---

## 逐项复验（修复前 = v1.0.6 精确量测；修复后 = 本轮真实渲染量测）

### 1. 375 台灯罩 × 右窗帘（P2）→ **修好**
- 做法：短屏（`groundY < 7u`）窗户 **winY 1.5u→0.8u、winH 2.1u→1.9u**（比建议的 0.9u 再多上移 0.1u，保证交集为 0），台灯仍在桌面右侧。
- 修复前：灯罩×右窗帘 **31×16px**（占灯罩 91.2%）。
- 修复后：**交集 0**（x 方向重叠 31px，但 y 方向：右窗帘底 204.2 / 灯罩顶 207.2 → **间隙 3.0px**）。
- 截图：`compare-375-lamp-curtain.png`（左 v1.0.6 / 右 v1.0.7）、`B01-fix-375.png`。
- 回归：390 灯罩×窗帘仍有 59px 竖直间隙；1280 灯罩与右窗帘 x 方向不重叠（交集 0）。

### 2. FAB 列压饮水机（P2，地板 30% 回归）→ **修好**
- 做法：`#fabs` 由 4 连列改 **2×2 网格**（`grid-template-columns: repeat(2,44px); gap:8px`，仍贴右下、仍 44px 圆）；角标全部收进按钮（`top/right:1px`，精力左下 1px、文案去空格「精力100」9px）。
- 修复前：FAB×饮水机 **390 1085px²（17%）/ 375 2114px²（33%）/ 1280 448px²**；角标最大外凸 **5.9px**。
- 修复后：三视口 **交集 0/0/0**（竖向净空 -69px / -27.8px / -56px）；网格实测 96×96、4 个 44×44、列/行间距 52px；角标 **最大外凸 0px**、**角标互相重叠 0 组**、全部 `inside=true`。
- 截图：`compare-390-fabs.png`、`compare-375-fabs.png`、`compare-1280-fabs.png`、`z-fix-v390-fabs-cooler.png`、`z-fix-v375-fabs-cooler.png`、`z-fix-v1280-fabs-cooler.png`。
- 新不变量测试：`src/render/scene-metrics.test.ts` 新增「FAB 2×2 网格 × 饮水机矩形 = 0（390/375/1280）」+「吸附高度是 16/scale 整数倍」两条。

### 3. 回合制老板结果停留过短（P2）→ **修好**
- 做法：`src/ui/boss-panel.ts` 新增 `BOSS_RESULT_MS = 850`，`setTimeout(260 → BOSS_RESULT_MS)`。
- 修复前：**261.9ms**（play-reviewer-2 量测）。
- 修复后：页面内 MutationObserver 实测 `.boss-result` 出现 → 面板隐藏 = **850.8ms**；结果文本「王总：屏幕挺干净啊。 +90」。
- 截图：`compare-boss-result.png`（左 v1.0.6 / 右 v1.0.7）、`A03-fix-boss-result.png`。
- 新测试：`src/ui/boss-panel.test.ts` 断言 `BOSS_RESULT_MS ≥ 800`。

### 4. 公告板便签微出框（P3）→ **修好**
- 做法：`ny boardY+0.42u→+0.52u`、`nx boardX+1.62u→+1.58u`、便签 `boardX+1.55u→+1.50u`。
- 修复前：文字上沿高出便签 **1.5px**、右缘超板框 **2px**。
- 修复后：文字顶 = 便签顶 **+3px（内侧）**、文字右 = 便签右 **-11px（内侧）**、便签右 = 板框右 **0px**、便签上方/右侧溢出带文字像素 **0 / 0**。
- 截图：`compare-390-board-note.png`、`z-fix-390-board-note.png`（8×）。

### 5. 投影仪 × 挂钟相切（P3）→ **修好**
- 做法：`clockY (w/scale<120 ? 1.3 : 2)u → 1.3 : 2.1u`（挂钟下移 0.1u = 4.8px）。
- 修复前：相切/重叠 **1.1px**。
- 修复后：投影仪机身底 149 → 挂钟顶 154.2 → **竖向间隙 5.2px**，交集 0。
- 截图：`compare-390-projector-clock.png`、`z-fix-390-projector-clock.png`（6×）。

### 6. 猫窝浮空 + 桌腿压窝 + 猫辨识度（P3）→ **修好**
- 做法：`by groundY-0.78u→-0.765u`、`bx vw/2-0.15u→-0.24u`；猫新增 **2 只耳朵 + 2 根胡须 + 尾巴上翘段**。
- 修复前：窝底浮 **2px**、右侧桌腿压窝 **1.5px**。
- 修复后：窝底离地 **1px**（视觉贴地，阴影接住）、桌腿×窝 **0 重叠**、猫毛色矩形 **3→6 块**（耳朵/收尾可辨）。
- 截图：`compare-390-catbed.png`、`z-fix-390-catbed.png`（8×）。

### 7. 马克杯压显示器键盘（P3）→ **修好**
- 做法：马克杯 + 文件堆整体移到桌面左侧（杯 `deskX+0.02u`，文件 `deskX+0.42u`，接触阴影同步）。
- 修复前：杯 × 键盘 **17×22px**。
- 修复后：杯 × 显示器精灵 **交集 0**（杯右缘 130.3 < 人物左缘 148 < 显示器 205）；也不压人物。
- 截图：`compare-390-mug.png`、`z-fix-390-mug-keyboard.png`（6×）。

---

## 已验收项不回归（v1.0.6 已修，本轮只做校验）

| 校验项 | 390 | 375 | 1280 | 结论 |
|---|---|---|---|---|
| 人物底边 vs 桌板底（负=藏在桌后） | **-5px** | **-5px** | **-6px** | 仍不露脚 ✓ |
| 饮水机底边 vs 地面线 | **0** | **0** | **0** | 仍精确贴地 ✓ |
| 地板占画布比 | 0.299 | 0.300 | 0.299 | 仍 30% ✓ |
| 画布 / 商店高度（对齐 v1.0.6 基线） | 595 / 174.5 | 454 / 158 | 551 / 174.5 | 一致 ✓ |
| FAB 尺寸 | 44×44 | 44×44 | 44×44 | 一致 ✓ |
| 截图模态断言 / 运行时错误 | 全部通过 | 全部通过 | 全部通过 | 0 错误 ✓ |
| <80ms 连点丢弃（防作弊） | 未改动 | 未改动 | 未改动 | 保持 ✓ |

真实点击覆盖：`grant(1e12)` 后**真实点击买 3 次升级**（coffee/phone/water，全部命中）+ **真实点击买齐 8 件家具**（8/8，`hitOk=true`，2 次真实滚轮滚动）+ 真实点击打开/关闭小队、日报 + **真实点击老板选项**（结果 +90）。

---

## 已知副作用 / 遗留（如实记录，非本轮验收项）

1. **2×2 网格压住地毯右上角（新）**：390 `21×34=714px²`、375 `29×75.2=2180.8px²`、1280 `0`。原因：底部锚点 + 地毯宽度 4.6u 在 375 上铺到 x≈297，网格左缘 269。**建议下轮**：矮屏地毯宽度 `4.6u→3.8u`（或把网格再右移 8px），属"按钮压在平面地毯上"而非压立体道具，可接受。
2. **1280 短屏灯罩仍像"显示器右上悬浮黄块"**（灯杆被显示器挡住）：v1.0.6 起就如此，非本轮改动引入；P3。若要彻底干净，可短屏只画光锥不画灯罩（lead 原备选方案）。
3. **窗户上移后，吊灯灯罩/光锥与窗顶有轻微交叠**（像吊灯挂在窗前）：视觉可接受，P3。
4. **便签文字仍只显示 2–3 字**：既有"按便签宽截断"策略，本轮只按 lead 要求修位置（不再出框），未改截断策略。

---

## 构建 / 测试 / 版本

- `npm run build`：**✓**（tsc --noEmit + vite build，dist 已重建，dist 在 .gitignore 中）。
- `npx vitest run`：**50 文件 / 294 例全部通过**（基线 289 例；新增 scene-metrics 4 例 + boss-panel 1 例）。
- 版本：`src/version.ts` = **1.0.7**；`public/updates.json` = **1.0.7**（前置 5 条中文 notes：P2 台灯/网格/老板结果/角标 + P3 打磨，共 38 条）。
- **未提交**：`git status` 仅显示预期改动（见下），无 commit/push/deploy。

**改动文件（供你提交；`git diff --numstat` 实测）**
```
 M public/updates.json               (+7  -2)  版本 1.0.7 + 5 条中文 notes
 M src/render/scene.ts               (+44 -23) 短屏窗户上移/缩高、挂钟下移、便签微调、猫窝/猫、马克杯、吸附高度 helper
 M src/render/scene-metrics.test.ts  (+71 -1)  吸附高度不变量 + FAB×饮水机矩形不相交（3 视口）
 M src/style.css                     (+15 -9)  FAB 2×2 网格、角标收进按钮、精力 9px
 M src/ui/boss-panel.ts              (+7  -1)  BOSS_RESULT_MS=850
 M src/ui/team-panel.ts              (+1  -1)  精力角标文案去空格
 M src/version.ts                    (+1  -1)  1.0.7
?? src/ui/boss-panel.test.ts         (新增 12 行) 结果可见 ≥800ms
?? playtest/play-review-fix/         (新增)    本轮真实点击复验证据（可选择性提交）
```

> ⚠️ `playtest/report.json`（+736/-716）在**本次工作开始前就已经是修改状态**，不是本轮改的，提交时请排除。

---

## 自评分（v1.0.7，基于复验后状态）

**画面协调 7.8 / 像素一致性 8.0 / 可读性 7.6 / 细节完成度 8.3 / 操作手感 8.6 → 综合 8.1/10**
（v1.0.6 复审 7.9 → 本轮 +0.2：饮水机不再被按钮压、角标收进、老板结果可读、台灯/窗帘、便签/投影/猫窝/马克杯四处细节干净；扣分主要在地毯被网格压角、1280 灯罩悬浮、便签仍 2–3 字、地板/桌面留白等既有问题。）

## 可交付：**是**（无 P0/P1；仅剩上述 P3/下一轮优化项）

## 复现
```bash
# 1) 真实点击复验（自动清理 Chrome）
node playtest/play-review-fix/verify.mjs
# 2) 量测 + 放大裁切 + before/after 对照
cd playtest/play-review-fix && python3 analyze.py && python3 crops.py
```