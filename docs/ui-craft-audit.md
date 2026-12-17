# 前端「AI 味」体检报告

> 日期：2026-12-10　分支：`aki/personal`　范围：`apps/web/src`（38 文件 / 339 KB，CSS 7542 行、8 个页面、5 个组件）
> 方法：按 `emilkowalski/skills` 的 `emil-design-eng`（Review Format：Before / After / Why）与 `review-animations/STANDARDS.md` 的硬数值做静态扫描 + 人工抽样。**未做浏览器实测**（见文末「未验证项」）。
> 状态：评审稿，未改动任何代码。

## 0. 一句话结论

「AI 味」不是配色不好看，而是三类缺陷叠加：

1. **结构**：5 个 CSS 文件靠 `import` 顺序互相覆盖，三套 token 并存，同一个按钮有 5 处定义。
2. **反馈**：全站只有 1 处 `:active`，49 处 `:hover` 且没有触屏门控——界面「不响应」，这是"感觉像个假产品"的最大来源。
3. **装饰**：38 处渐变 + 75 处阴影 + 10 处玻璃模糊 + 45 个 emoji，装饰替代了信息层次。

修法不是「换个好看的主题」，而是逐条把错误默认值换掉。

## 1. 机器扫描证据

| 指标 | 实测 | Emil 的标准 | 判定 |
| --- | --- | --- | --- |
| `transition: all` | 10 | 0（必须写明属性） | ✗ |
| `:active` 按压反馈 | **1** | 所有可按元素 | ✗ |
| `:hover` 有触屏门控 | **0 / 49** | 100% | ✗ |
| 自定义缓动曲线 | 1（且是 Material 默认） | ≥3（进出 / 位移 / 抽屉） | ✗ |
| UI 动效 > 400ms | 7（3 处布局属性过渡 + 4 处常驻循环） | 0（弹窗/抽屉/toast 例外） | ✗ |
| `@keyframes` 用于高频元素 | 4 | 0（用 transition） | ✗ |
| 渐变 | 38 | 视设计而定，通常 ≤2 | 需决策 |
| `backdrop-filter` | 10 | 仅浮层 | 需决策 |
| `box-shadow` | 75 | ≤2 档 | ✗ |
| 圆角取值种类 | **30 种**（18 种硬编码 px） | ≤3 档 + 全圆 | ✗ |
| 字号取值种类 | 20+ 种，**96 处 ≤10.5px** | 6 档，正文 ≥12px | ✗ |
| emoji 当图标 | 45 | 0 | ✗ |
| `prefers-reduced-motion` | 4 处，且用 `transition: none` | 位移类全覆盖，保留透明度 | ✗ |
| 手搓 Modal 的可访问性 | 无 `role` / 无 Esc / 无焦点陷阱 / 无滚动锁 | 必须 | ✗ |

## 2. A 类 · 结构性问题（P0，先修）

| # | 位置 | Before | After | Why |
| --- | --- | --- | --- | --- |
| A1 | `main.tsx:7-11` | `style → theme → pages → design → mobile` 五层依次 import，后者靠顺序覆盖前者 | 用 `@layer tokens, base, components, pages` 显式分层，每层只许向下覆盖 | 现在改一处按钮要翻 5 个文件，且谁赢取决于 import 顺序 |
| A2 | `style.css:7` / `theme.css:9` | `--primary` 同时是小红书红 `#ff2442` 和青柠 `#c8f169` | 单一 `--brand`，旧主题层删除 | 同一变量两个语义，任何"品牌色"改动都不可预测 |
| A3 | `style.css:100`、`theme.css:202`、`design.css:96`（另有 `design.css:482`、`mobile.css:104` 两处页面级变体） | 全局 `.btn-primary` 定义 3 次；圆角 50px / 12px 并存，文字色 `#fff` / `var(--ink)` 并存 | 单一定义 | 同一按钮在不同页面圆角不同、深底白字与浅底黑字打架 |
| A4 | `pages.css:140` / `design.css:144` | `.card` 定义 2 次（内边距 18 / 20px，圆角区分两套 token） | 合并为 1 处 + 1 套 token | 卡片是最高频容器，容差会满地开花 |
| A5 | 全站 | 351 处 `font-size` 中只有 44 处用 `var(--font-*)` | 全部走 token | token 只是装饰，实际没人用 |

## 3. B 类 · 交互反馈（P0，感知最强）

| # | 位置 | Before | After | Why |
| --- | --- | --- | --- | --- |
| B1 | `style.css:114`（全站唯一） | `.btn-primary:active { transform: scale(0.97) }` | 所有可按元素（按钮、卡片、列表项、tab）统一 `:active { transform: scale(0.97) }` + `transition: transform 160ms var(--ease-out)` | 按压反馈是"界面听见你了"的唯一信号；7500 行里只有 1 处，等于所有可点元素点下去像图片 |
| B2 | `design.css:107`、`563`、`991`、`1536`；`style.css:111`、`809`、`1041`；`theme.css:632` | hover 时 `translateY(-1px ~ -2px)` 上浮 | 删掉位移，只改背景/描边/文字色 | 上浮是"AI 味"最典型的动作：Linear / Vercel / Stripe 的按钮悬停基本不位移，位移会让列表抖动、破坏基线 |
| B3 | 49 处 `:hover` | 无媒体查询，触屏点一下会激活 hover | `@media (hover: hover) and (pointer: fine) { … }` | 手机上留下"点完亮半秒"的粘滞态 |
| B4 | `theme.css:212` | `.btn-primary:hover { filter: brightness(1.03) }` | 改 `background`/`border-color` 的明度阶 | `filter` 会触发离屏合成，且 3% 的亮度差人眼几乎不可见，只增加渲染成本 |

## 4. C 类 · 动效数值（P1）

| # | 位置 | Before | After | Why |
| --- | --- | --- | --- | --- |
| C1 | `style.css:107`、`130`、`157`、`310`、`379`、`434`、`609`、`768`、`1038`、`1187` | `transition: all var(--fast) var(--ease)` | `transition: transform 160ms var(--ease-out), background 160ms ease` | `all` 会把未来的 `width/height/filter` 全带上，产生意外动画与重排 |
| C2 | `style.css:45` | `--ease: cubic-bezier(0.4, 0, 0.2, 1)`（Material 默认，全站唯一曲线） | 三件套：`--ease-out: cubic-bezier(0.23,1,0.32,1)`；`--ease-in-out: cubic-bezier(0.77,0,0.175,1)`；`--ease-drawer: cubic-bezier(0.32,0.72,0,1)` | 内置曲线太弱，动效"没劲"就是这里来的 |
| C3 | `style.css:919`（0.6s）、`design.css:700`（0.6s）、`design.css:791`（0.5s） | 布局属性做 500–600ms 过渡 | 进度类用 `transform: scaleX()` + 400ms `ease-out`；折叠用测高 + 250ms | 超过 300ms 的 UI 动效会被感知为"卡"，且 `width/height` 触发全流程重排 |
| C4 | `style.css:625`、`1093`、`1101`、`1303` | 新消息、列表项、toast 用 `@keyframes` 播放入场 | 改 `transition` + `@starting-style` | keyframes 被打断就从零重来：连发两条消息时第二条会闪 |
| C5 | 弹层（`.modal-sheet`、popover） | 统一 `transform-origin: center` | 弹窗保持居中；popover/dropdown 用 `transform-origin: var(--transform-origin)` 从触发点展开 | 从中心缩放的气泡让人分不清它从哪来 |
| C6 | `design.css:2109` | `@media (prefers-reduced-motion: reduce) { transition: none }` | 保留 `opacity`/`color` 过渡，只去掉位移与缩放 | reduced-motion 是"更少更轻"，不是"全关"——现在等于把按钮的按压反馈也一起删了 |
| C7 | `Modal.tsx` / `Toast.tsx` | 组件卸载即消失，无退出动画 | toast/modal 增加 200ms 退出（`data-ending-style` 或两段式卸载） | 所有东西"啪"地消失，是最容易被察觉的廉价感 |
| C8 | `style.css:186`（`float` 3s）、`style.css:695`（`dotPulse` 1.4s）、`pages.css:2660`（`chat-mic-pulse` 1s） | 装饰性元素常驻无限循环 | 删除，或改为事件驱动（录音中才播） | 常驻循环永远在烧合成器；"一直在动"比"该动时动"廉价得多 |

## 5. D 类 · 材质与层次（P1，需先定视觉基线）

| # | 位置 | Before | After | Why |
| --- | --- | --- | --- | --- |
| D1 | `style.css:10`、`theme.css:12`，被 15 处引用（按钮、数字、头像、气泡、进度条…） | `--primary-gradient` 当万能装饰 | 要么只保留 1 处品牌标记用渐变，要么全删改纯色 | 渐变被当成"高级感"贴满全站，是 AI 味的头号来源 |
| D2 | `theme.css:66-68`、`82-84`、`351-352` | 页面背景叠 1px 网格 + 横向扫描线 + 径向光晕 | 删除；层次交给留白与描边 | 网格是"科技感模板"的默认套路，与内容毫无关系，且和文字抢注意力 |
| D3 | `design.css:103`、`110` | 彩色发光阴影 `0 12px 24px -18px rgba(159,221,74,.95)` | 中性两档阴影：`0 1px 2px rgba(16,24,40,.06)` / `0 8px 24px -16px rgba(16,24,40,.18)` | 发光阴影让所有卡片"漂浮"，破坏层级；阴影的职责是暗示高度，不是装饰 |
| D4 | `theme.css:116`、`613`；`pages.css:1736`、`1812`、`1972`、`2038`、`2163`、`2184`、`2240` | 10 处 `backdrop-filter`，含静态卡片与服务端渲染的区块 | 只保留真正覆盖在内容之上的浮层（抽屉、弹窗遮罩、移动端历史层） | 玻璃模糊在低端机上是显著掉帧源，静态元素用它是纯装饰 |
| D5 | 全站 | 30 种圆角取值（18 种硬编码 px：`999px` 25 次、`50%` 17 次、`10/11/12/13/14/16/18/20/22/24/36/46/50px`） | 3 档：`4px`（小控件）/ `8px`（卡片）/ `12px`（容器）+ 全圆仅用于头像/开关 | 圆角失去尺度感后，"哪个更大"就失效了；AI 生成的界面永远在用 12–20px |

## 6. E 类 · 排版（P1）

| # | 位置 | Before | After | Why |
| --- | --- | --- | --- | --- |
| E1 | 全站 | 96 处字号 ≤10.5px（`9px` 24 处、`9.5px` 20 处、`10px` 31 处、`10.5px` 21 处） | 正文最小 13px；辅助信息 12px；标签 11px 且仅等宽英文/数字 | 9px 中文在 1x 屏基本不可读，只能靠"看起来精致"骗过设计者自己 |
| E2 | 全站 56 处 | 中文标签加 `letter-spacing: 0.1~0.22em` | 中文不加大字距（block 间距解决呼吸感）；等宽大写英文标签保留 0.08em | 中文加字距等于把词拆散，句读感消失 |
| E3 | 8 处 `text-transform: uppercase` | 中文/中英混排也大写 + 微字距 | 仅用于纯英文的 eyebrow 标签 | 是"AI 仪表盘"的视觉签名 |
| E4 | 全站 | 20+ 种字号（含 `13.5px`、`12.5px`、`11.5px`、`9.5px` 这类半像素级手工微调） | 6 档字阶并全部 token 化 | 半像素级微调说明没有体系，只在局部凑好看 |

## 7. F 类 · 组件与可访问性（P2）

| # | 位置 | Before | After | Why |
| --- | --- | --- | --- | --- |
| F1 | `Modal.tsx:31-52` | `<div onClick>` 遮罩 + 无 `role="dialog"`、`aria-modal`、Esc 关闭、焦点陷阱、body 滚动锁 | 用 Base UI Dialog，或至少补齐这 5 项 | 现在键盘用户打开弹窗后焦点还在背后的页面上，Esc 也关不掉 |
| F2 | `Toast.tsx` + `style.css:1291` | 手搓 toast（1.1 KB 组件 + 自写入场动画） | Sonner（`ease` 400ms、堆叠、滑动关闭、`duration: Infinity` 等都有现成实现） | 手搓 toast 是 `pick-ui-library` 里点名的第一号错配 |
| F3 | 12 个文件 45 处 | emoji 当图标：`🗣️🎯💚💸📱🔒👤📧🎁😵🌱🔥🍃🔍📋💡⚠️📚🏷️🎙🧪🔊🔇` | 统一线性 SVG 图标集（或去掉图标改纯文字） | emoji 是"AI 生成感"最强信号：跨平台渲染不一致、无法随主题变色、字重与正文不匹配 |
| F4 | `BudgetPage` 10 处、`Dashboard` 4 处、`Memory` 3 处、`Profile` 1 处、`Chat` 1 处 | `style={{ marginTop: 16 }}` 之类内联样式 | 提到 CSS 类 | 内联样式绕过了 token 与层叠规则，是体系漏气的裂缝 |
| F5 | `design.css:177-188` | 空状态 = 居中 emoji（`font-size: 24px`）+ 一行灰字 | 轻量图形或干脆只留一句可行动文案 | "😵 还没有数据"是最典型的 AI 空状态 |

## 8. 仓库给不了答案的 3 个决策（需要你定）

`emilkowalski/skills` 只覆盖手艺（动效、反馈、可访问性、数值），不覆盖视觉风格。下面三件事必须你拍板，否则我只能按"更保守"猜：

1. **气质**：继续「赛博 · 科技感」（深海军蓝 + 青柠 + 网格 + 等宽微标签），还是转向「金融工具」的克制路线（中性灰白 + 单一强调色 + 大量留白）？现在这套是两者混在一起，所以哪边都不像。
2. **品牌色**：`#c8f169` 作填充尚可，但作文字在浅底上对比度严重不足（`style.css:102` 还是白字、`theme.css:204` 已改黑字——两套并存）。要不要换成对比度达标的色值？
3. **依赖政策**：AGENTS.md 写「不引入新依赖，除非说明理由」。是否允许为这次重构引入 `sonner`（toast）、`@base-ui-components/react`（弹窗/抽屉）、`motion`（手势与打断）？只允许 CSS 的话，F1/F2 就只能手工补齐，工作量差 3 倍。

## 9. 建议的修复顺序

| 阶段 | 内容 | 产物 | 风险 | 验收 |
| --- | --- | --- | --- | --- |
| **P0-a** | A 类结构 + B 类反馈（只动 CSS，不动 DOM） | 1 个 PR：`@layer` 分层 + 单 token + 全站 `:active` + hover 门控 | 低（无逻辑改动） | 目视 + `pnpm build` |
| **P0-b** | C2/C1：缓动三件套 + 去掉 `transition: all` | 并入 P0-a | 低 | `/review-animations` |
| **P1** | E 类排版（字阶、最小字号、字距） | 1 个 PR | 中（会改变布局密度，需逐页看） | 截图对比 |
| **P1** | D 类材质（先定第 8 节决策） | 1 个 PR | 中 | `/break-ui` 极端数据 |
| **P2** | F 类组件（Modal/Toast/图标，依赖第 8 节决策） | 按组件拆 PR | 中高 | `/interrupt-ui` + 键盘走查 |
| **收尾** | 把结论固化成 `DESIGN.md`（禁渐变按钮、圆角仅 3 档、最小字号 12px…） | 1 个 PR | 低 | 下次 agent 不再犯 |

## 10. 未验证项

- **没有浏览器实测**：本报告全部基于静态扫描，未起 `vite dev`、未截图、未在真机验证 hover/reduced-motion 的实际表现。
- **对比度**未用工具逐项计算，只标注了明显不足的用例。
- **性能**未跑 Lighthouse，`backdrop-filter` / `filter` 的实际掉帧幅度未测。
- 复跑方式：`pnpm --filter @cyberbudget/web dev`，逐页对照本表打勾。

## 11. 变更记录

### Phase 1 · 令牌统一与交互反馈（2026-12-10，未提交）

**已完成：**

| 项 | 内容 | 文件 |
|---|---|---|
| A1/A2/A5 | 三个 `:root`（style / theme / design）合并为单一真源；41 个在用变量全部有定义 | 新增 `tokens.css`，`main.tsx` 首位 import |
| B1 | 全站按压反馈：20 个高频可点元素统一 `:active { transform: scale(.97) }` | 新增 `interactions.css`，末位 import |
| B3（部分） | 14 个高频元素在 `@media (hover: none)` 下取消 hover 位移；新增 `:focus-visible` 焦点环 | `interactions.css` |
| C1 | 10 处 `transition: all` → 显式属性列表 | `style.css` |
| C2 | `--ease` 升级为强 ease-out `cubic-bezier(.23,1,.32,1)`；新增 `--ease-in-out` / `--ease-drawer` | `tokens.css` |
| P0-b | `--primary`/`--accent` = `#047857`（5.16:1 文字、5.48:1 白字填充）；`--text-muted` `#9aa3b2`→`#6b7280`（2.4:1→4.55:1）；青柠降级为 `--signature`，仅深底域使用 | `tokens.css` |
| 新增 | `[data-surface="deep"]` 深色域令牌（Chat/Avatar 用，尚未挂载到 DOM） | `tokens.css` |

**验证**：`pnpm --filter @cyberbudget/web build` 通过（tsc + vite，CSS 102.18 kB / gzip 19.5 kB）；产物中 `:root` 仅 1 处、`transition:all` 0 处。

**未做（Phase 2+）**：A3/A4 重复定义合并、B2 hover 上浮、B4、C3–C8、D 类全部（渐变/网格/发光/玻璃/圆角）、E 类全部（字号/字距）、F 类全部（Modal/Toast/emoji）。

### Phase 1.5 · 剩余 P0（2026-12-10，未提交）

| 项 | 内容 | 结果 |
|---|---|---|
| B4 | `.btn-primary:hover` 的 `filter: brightness(1.03)` → 白色薄膜叠加提亮 | 去掉离屏合成；提亮变得可见 |
| B2 | 删除 7 处 hover 上浮（`translateY(-1~2px)`），改为描边/阴影/底色变化 | 悬停不再顶起控件；顺带修掉 `.btn-primary` 遗留的小红书红阴影 |
| B3 | 其余 46 组 `:hover` 在源码处包进 `@media (hover: hover) and (pointer: fine)` | 触屏不再有「点完亮半秒」的粘滞态 |
| A3 | `.btn-primary` 3 处定义（`style` / `theme` / `design`）合并为 1 处，按最终生效值落地 | 全局唯一真源 |
| A4 | `.card` 2 处定义合并为 1 处（20px 内边距、`var(--radius-lg)`、`--card-shadow`） | 全局唯一；卡片圆角 18px → 16px 归到档位 |

**勘误**：B2 原记为「10 处 hover 上浮」，实测其中 3 处并非 hover —— `float`、`toastIn` 两个 `@keyframes`，以及 `.nav-item.active .nav-icon` 的激活态图标位移。真实 hover 上浮为 **7 处**，已全部移除。

**验证**：`pnpm --filter @cyberbudget/web build` 通过（CSS 106.24 kB / gzip 19.70 kB）；`.btn-primary` 与 `.card` 全局各 1 处；全部文件花括号平衡；`:hover` 总数保持 51。

**门控时发现并修掉的回归**：`.session-item:hover .session-delete { display: flex }` 是**功能性** hover（删除按钮平时 `display:none`，靠悬停出现）。若一并包进 `(hover:hover)`，触屏用户将永远看不到删除入口。已单独处理：该规则不加门控，补 `:focus-within` 键盘路径，并在 `(hover:none)` 下常显删除按钮。**结论：所有「靠 hover 才出现」的规则都不能盲目门控，B3 的机械包裹必须逐条甄别。**

**Phase 1.5 后剩余 P0**：仅 **A1**（`@layer` 分层），按计划放到 Phase 2 开头（重复定义已合并，此时锁顺序验证面最小）。

### Phase 2 · 材质收敛（2026-12-17，已提交 `ac5dd17` / `497d4d3` / `25294d7`）

| 项 | 内容 | 扫描结果 |
|---|---|---|
| D1 渐变 | 主按钮渐变改为 `var(--accent)`；账本域径向光晕、`advice` 渐变底、`auth-page` 浅色渐变、分类条渐变、hover 白膜渐变全部改纯色；扫描线/网格删除 | `gradient(` 33 → **9**：7 处深色域 linear-gradient 表面 + 1 处 `.avatar-stage-foot` 底部渐隐 + 1 个未被引用的 `--signature-gradient` 令牌 |
| D2 背景纹理 | `page-container` 径向光晕、`hero-card::after` / `sidebar::after` 扫描线、`auth-page` repeating 网格删除 | 0 处 `repeating-linear-gradient` |
| D3 阴影 | 原生 elevation 阴影全部改用 `--shadow-sm` / `--shadow` / `--shadow-lg` / `--card-shadow`；装饰性光晕（auth-mark、hero-bar、状态点、侧栏激活条、`.btn-primary` 青柠 glow）删除 | 59 处 `box-shadow`：37 处走 token，19 处是状态环/焦点环/inset 指示条（保留），1 处 `.mobile-frame` 设备外框 |
| D4 毛玻璃 | 删除 6 处装饰性 `backdrop-filter`（聊天气泡/胶囊/按钮/底部导航/状态徽标），背景提高不透明度；`.bottom-nav` 改 96% 白 | 10 → **2**：`.chat-avatar-sheet-mask` 遮罩、`.chat-history` 磨砂历史层 |
| D5 圆角 | 圆角收敛为 `--radius-sm 8px` / `--radius 12px` / `--radius-lg 16px` 三档 + 全圆（999px / 50%）；`--radius-xl` 并入大档；硬编码 `9/10/11/12/13/14/16/18/20/22/24/50/3/2px` 与复合圆角全部换 token；`pages/avatar.css` 一并纳入 | 取值表只剩 token 三档 + 全圆 + 设备外框 36/46px；气泡尾巴单角 4/5px 保留 |

**验证**：每步 `pnpm --filter @cyberbudget/web build` 通过（CSS 108.42 → 106.49 kB / gzip 19.01 kB）。

**已知取舍**：`--radius-xl` 保留为别名；`--signature-gradient` 目前无引用；`.mobile-tabs` 等深色浮层仍用设备自己的阴影档位（移动端外框 `mobile-frame` 的设备阴影不计入 UI elevation）。

**Phase 2 后剩余**：

- **A1** `@layer` 分层 —— 未做（`@layer` 0 处）
- **C3–C8** 动效：布局属性长过渡、`@keyframes` 入场（15 个）、popover 的 `transform-origin`、reduced-motion 全关（5 处）、Modal/Toast 无退出动画、`infinite` 常驻循环（9 处）
- **E1–E4** 排版：`font-size` 字面量 333 处，其中 **104 处 ≤10.5px**；`letter-spacing` 59 处；字面量字号 33 种；仅 43 处走 `var(--font-*)`
- **F1–F5** 组件：Modal 无 `role="dialog"`/Esc/焦点陷阱；手搓 Toast 未换 Sonner；emoji 图标约 38 个；内联 `style={{}}` 39 处；空状态 emoji
- **收尾** `DESIGN.md` 未写
