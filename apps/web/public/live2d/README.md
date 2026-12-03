# Live2D fixture

独立预览页：`/live2d-fixture.html`，用于验证 Live2D 渲染、状态机和口型参数，不影响现有 `AvatarPage`。

## 模型

- **Arch-chan** by RavioliMavioli
- 归档仓库：[Speykious/arch-chan](https://github.com/Speykious/arch-chan)
- 许可：**CC0 1.0 Universal**（见 `arch-chan/LICENSE-CC0.md`）
- 包含：`moc3`、texture、physics、cdi3、Mouse 表情、model3.json

### 鲸鱼娘（非商用展示）

- 仓库：[Andersen216/dsh-whale-girl-live2d](https://github.com/Andersen216/dsh-whale-girl-live2d)
- 许可：**CC BY-NC-SA 4.0**，仅非商用；署名：上善无形 / ZipZipPipe / 氵六青
- 包含：`moc3`、双 texture、physics、cdi3、8 个 motion、表情与 model3.json
- 预览：`/live2d-fixture.html?model=whale`
- 不要用于商业发布；模型文件与 `PROVENANCE.md` 一起保留。

## 运行时

| 文件                             | 来源                           | 许可                   |
| -------------------------------- | ------------------------------ | ---------------------- |
| `vendor/pixi.min.js`             | pixi.js 6.5.10                 | MIT                    |
| `vendor/cubism4.min.js`          | pixi-live2d-display 0.4.0      | MIT                    |
| `vendor/live2dcubismcore.min.js` | Live2D Cubism Core（官方 CDN） | Live2D Cubism SDK 许可 |

> Cubism Core 是专有运行时，商用/分发前需确认 Live2D Cubism SDK 的许可条款；模型 CC0 不覆盖 Core。

## 使用

```bash
pnpm --filter @cyberbudget/web build
# 打开 http://127.0.0.1:8000/live2d-fixture.html
# 鲸鱼娘：http://127.0.0.1:8000/live2d-fixture.html?model=whale
```

## 已知边界

- 这是 **fixture**，还没有接 `/chat` 或 TTS 音频；
- `ParamMouthOpenY` 目前由定时正弦/滑杆驱动，用于验证口型参数；
- 后续接入真实 TTS 后，应改为 WebAudio 音量包络或 viseme 时间轴驱动；
- 官方 Live2D 示例模型（Hiyori/Mao 等）**不允许再分发**，不要提交到仓库；只能本地使用。
