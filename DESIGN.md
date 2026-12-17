# DESIGN.md · CyberBudget 前端设计规范

> 适用范围：`apps/web/src`。唯一令牌真源：`apps/web/src/tokens.css`（`main.tsx` 第一个 import）。
> 依据：`docs/ui-craft-audit.md` 的体检结论 + 方案 C「分域治理」。
> 本文件是硬规则：新增或修改 UI 时按此自查；例外必须在这里写明理由。

## 0. 先记住三条

1. **不要新造数值**。颜色、字号、圆角、阴影、缓动都从 `tokens.css` 取。
2. **装饰不能替代层次**。层级靠留白、字重、描边与两档高度阴影，不靠发光、渐变、毛玻璃。
3. **反馈要及时、克制**。按下有 `:active`，悬停只在有鼠标时生效，动效 < 300ms，且只动合成属性。

## 1. 分域：两个域，两套气质

| 域             | 用在哪                           | 底色                            | 强调色                                                                  |
| -------------- | -------------------------------- | ------------------------------- | ----------------------------------------------------------------------- |
| 账本域（浅底） | 总览、交易、预算、档案等页面     | `--bg #f4f6fa` / `--card #fff`  | `--accent #047857`（白字 5.48:1、浅底文字 5.16:1）                      |
| 沉浸域（深底） | 对话页舞台、头像、登录等深色表面 | 深色 linear-gradient 或深色纯色 | `--signature #c8f169`（深底 14.63:1，**只做填充/描边/图标，不配白字**） |

- 浅底上 **禁止** 用 `#c8f169` 当文字（对比度 1.29:1）。浅底强调只用 `--accent` / `--accent-deep`。
- `--text-muted` 最低 `#6b7280`（4.55:1），不要再调浅。
- 语义色用 `--success / --warning / --danger` 与其 `-soft` 变体。
- 深色令牌挂在 `[data-surface="deep"]` / `.deep-surface` 上（目前尚未在 JSX 挂载，接沉浸域时为该容器加属性）。

## 2. 圆角：只有三档 + 全圆

| 令牌          | 值   | 用途                                   |
| ------------- | ---- | -------------------------------------- |
| `--radius-sm` | 8px  | 小控件：小按钮、输入框、小标签、进度条 |
| `--radius`    | 12px | 常规：输入组、中等容器                 |
| `--radius-lg` | 16px | 卡片、面板、弹层容器                   |
| `999px`       | —    | 胶囊按钮、chip、进度条                 |
| `50%`         | —    | 头像、圆点、开关                       |

- `--radius-xl` 只是历史别名（= `--radius-lg`），新代码不要再用。
- **禁止** 写 `border-radius: 10px / 14px / 18px / 20px / 24px` 这类裸值。
- 已批准例外：移动端设备外框 `36px / 46px`（`mobile-frame`、`mobile-screen`），聊天气泡的尾巴单角 `4px / 5px`。

## 3. 阴影：两档高度 + 卡片级，禁止彩色发光

| 令牌            | 用途                  |
| --------------- | --------------------- |
| `--shadow-sm`   | 贴地的小控件、列表项  |
| `--shadow`      | 悬停抬升 / 浮起的状态 |
| `--shadow-lg`   | 弹层、抽屉、toast     |
| `--card-shadow` | 卡片静止态            |

- **禁止** 青柠色 / 彩色 glow：`box-shadow: 0 0 20px rgba(200,241,105,…)` 一律不要。
- `box-shadow: 0 0 0 Npx …` 只用于焦点环、选中环；`inset …` 只用于指示条/内描边（不当作高度）。
- 只有 `.mobile-frame` 的设备外框阴影是例外。

## 4. 渐变、纹理、毛玻璃

- **账本域**：全部纯色。不要径向光晕、不要网格、不要扫描线、不要渐变底。
- **沉浸域（深底）**：只允许单层简单 `linear-gradient` 作为深色表面（当前保留 7 处：auth-page、hero-card、me-hero、chat-avatar-card / stage / sheet-stage、avatar 底栏渐隐）。不要叠 radial 光晕。
- `--primary-gradient` 是历史变量名，现等于 `var(--accent)`；新代码直接用 `--accent`。
- `backdrop-filter` 只允许在**真正覆盖内容之上的浮层**使用。当前仅 2 处：`.chat-avatar-sheet-mask`（遮罩）、`.chat-history`（移动端历史磨砂层）。
- 任何 `repeating-linear-gradient` 扫描线都不允许。

## 5. 排版

字阶（`tokens.css`）：`--font-xs 11 / --font-sm 13 / --font-md 15 / --font-lg 18 / --font-xl 22 / --font-xxl 28`。

- 正文最小 13px；辅助信息最小 12px；11px 只给等宽英文/数字标签。
- **禁止** `9px / 9.5px / 10px / 10.5px / 11.5px / 12.5px / 13.5px` 这类字面量（存量待 E 类任务清理）。
- 中文标签 **不加** `letter-spacing`；只有全大写英文等宽标签可加 `0.08em`。
- `text-transform: uppercase` 只用于纯英文 eyebrow。

## 6. 动效

- 缓动：`--ease-out`（进场，默认 `--ease` 指向它）、`--ease-in-out`、`--ease-drawer`。不要用 Material 默认曲线。
- 时长：`--fast .15s`、`--normal .25s`、`--slow .4s`。UI 动效 < 300ms；弹窗/抽屉/toast 是例外。
- 只动 `transform` / `opacity`；不要给 `width / height / top / left` 做长过渡，不要 `transition: all`。
- 入场用 `transition` + `@starting-style`，不要 `@keyframes`（被打断会从头再来）。
- 不要常驻 `infinite` 循环动画；要动就事件驱动（录音中、加载中）。
- `prefers-reduced-motion: reduce` 只去掉位移/缩放，**保留** opacity / color 过渡。

## 7. 交互反馈

- 所有可按元素：`:active { transform: scale(0.97) }`（统一在 `interactions.css`）。
- hover 一律包在 `@media (hover: hover) and (pointer: fine)` 里，避免触屏粘滞。
- **判定**：靠 hover 才出现的功能入口（如会话删除）不能门控，要补 `:focus-within` 并在 `(hover:none)` 下常显。
- 悬停不位移（no `translateY` 上浮）；用底色 / 描边 / 阴影变化。
- 键盘：`:focus-visible` 焦点环（`interactions.css`）。

## 8. 已知待办（不属于本规范已生效部分）

- **A1** 未引入 `@layer` 分层（仍靠 import 顺序：tokens → style → theme → pages → design → mobile → interactions）。
- **E 类** 排版存量：104 处 ≤10.5px 字号、59 处 `letter-spacing`、33 种字面量字号。
- **C 类** 动效存量：C3–C8（长布局过渡、15 个 keyframes 入场、reduced-motion 全关、Modal/Toast 退出动画、9 处 infinite）。
- **F 类** 组件：Modal 缺 `role="dialog"`/Esc/焦点陷阱；Toast 未换 Sonner；38 个 emoji 图标；39 处内联 style；空状态 emoji。
- 「微信式语音/文字双模式输入」未实现。

改动 UI 的 PR 请逐条对照本文件。过期条目或新例外请同时改这里并在提交说明写原因。
