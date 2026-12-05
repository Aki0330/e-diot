# ASR 基线能力规划（评审稿）

> 状态：**Draft / 待评审，未开始开发**  
> 分支：`docs/asr-baseline-plan`  
> 基线版本：`main@cb28a6a`  
> 目标：本期先用轻量基线模型跑通「语音输入 → 转写 → 回填对话框 → 发送给 Agent」的完整链路，不做流式、唤醒词、云端 ASR 或模型训练。

---

## 1. 目标与范围

### 1.1 本期目标

1. 在对话页输入气泡旁增加「按住/点击说话」入口；
2. 浏览器采集 16kHz 单声道音频，停止录音后上传本地 ASR sidecar；
3. sidecar 用 **faster-whisper base（int8/CPU）** 转写中文；
4. 转写结果回填到输入框，用户可编辑后发送；
5. 发送后继续走现有 `/api/v1/chat`、Piper TTS、Live2D 状态链路；
6. 失败、无麦克风、权限拒绝、sidecar 不可用时，文字输入始终可用。

### 1.2 本期不做

- 实时流式转写 / 边说边出字；
- 唤醒词、声纹、说话人分离；
- 云端 ASR / 第三方 API；
- ASR 模型微调；
- 数据库 schema 变更；
- 自动发送（转写后必须由用户确认/编辑）。

> 这里的 “basemodel” 指 **faster-whisper 的 `base` 规格**（Whisper base 权重，CTranslate2 int8），用于先跑通链路，不代表最终生产模型。

---

## 2. 现状与约束

### 2.1 已有语音链路

```text
ChatPage 输入气泡
  → 文本 /api/v1/chat
  → Agent 回复
  → Piper TTS :8101
  → Web Audio 播放
  → Live2D talking / 简单口型
```

当前已有：

- `services/tts`：FastAPI + Piper，`:8101`，`POST /tts` 返回 WAV；
- `apps/web/src/api/tts.ts`：前端 TTS 客户端；
- `apps/web/src/hooks/useSpeech.ts`：TTS 播放/回退；
- `ChatPage`：输入气泡、回复气泡、Live2D 状态；
- TTS 失败回退浏览器 Web Speech。

### 2.2 约束

- 浏览器麦克风需要 **HTTPS 或 localhost** 安全上下文；
- 移动端需要处理权限、键盘、后台切换；
- ASR 不能阻塞现有文字输入与 TTS；
- CPU 上同时跑 ASR、TTS、BGE 推理可能争抢资源，本期 ASR 采用低频批式，不做常驻流；
- 音频默认不落库、不落盘，只在请求内存中处理；
- 模型权重不提交仓库，放在 `tools/models/asr/`（已 gitignore 体系）。

---

## 3. 轻量模型调研

| 方案                            | 许可                                                                         | 体积 / 资源                                        | 中文                                                                             | 流式               | 适合度                          |
| ------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------ | ------------------------------- |
| **faster-whisper base（基线）** | MIT（代码）；Whisper 权重 MIT                                                | base 约 74M 参数，CTranslate2 int8，CPU 可跑       | 一般，短句/记账命令够用                                                          | 批式；可切片伪流式 | **本期首选**，Python 集成最简单 |
| **Vosk small-cn-0.22**          | Apache-2.0                                                                   | **42MB**，CPU 实时，内存约 300MB                   | 官方 WER：THCHS 17.15 / SpeechIO-02 23.54 / SpeechIO-06 38.29                    | 原生流式           | 极轻兜底/低配设备               |
| **SenseVoiceSmall**             | 代码 MIT；权重按 FunASR Model License（官方澄清允许商用，需署名/模型名要求） | 约 234M 参数；ONNX int8 数百 MB；非自回归，CPU/GPU | **中文/粤语强**；官方称同参数量下比 Whisper-Small 快 5×、比 Whisper-Large 快 15× | 可切片/第三方流式  | **下一阶段升级首选**            |
| **sherpa-onnx**                 | Apache-2.0                                                                   | C++/ONNX Runtime，支持 Python/Node/嵌入式；CPU     | 取决于模型（SenseVoice/Paraformer/Vosk）                                         | 原生流式           | 后续做流式/多端时的运行时       |
| **whisper.cpp base**            | MIT                                                                          | C/C++，无 Python；base 约 142MB                    | 与 Whisper base 同源                                                             | 切片               | 想彻底去掉 Python 时的备选      |
| **FunASR Paraformer-zh**        | MIT（代码，权重单独确认）                                                    | 约 220MB；CPU/GPU                                  | 中文强，支持标点/VAD                                                             | 原生流式           | 中文准确率优先、可接受更重依赖  |

### 3.1 推荐

**本期基线：faster-whisper `base`，int8，CPU，language=zh。**

理由：

- MIT，依赖简单（Python + CTranslate2），和现有 `services/tts` 的 FastAPI sidecar 模式一致；
- base 体积/速度适合先验证链路，不需要 GPU；
- 失败可快速替换为 SenseVoiceSmall，前端 API 契约不变。

**升级路线：**

1. 若中文短句准确率不够 → **SenseVoiceSmall**（FunASR 或 sherpa-onnx）；
2. 若设备内存/启动时间优先 → **Vosk small-cn**；
3. 若要做真正的边说边出字 → **sherpa-onnx + SenseVoice / Paraformer**，单独做流式阶段。

> 参考：[faster-whisper](https://github.com/SYSTRAN/faster-whisper)、[Vosk models](https://alphacephei.com/vosk/models)、[SenseVoice](https://github.com/FunAudioLLM/SenseVoice)、[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)、[whisper.cpp](https://github.com/ggml-org/whisper.cpp)、[FunASR](https://github.com/modelscope/FunASR)。

---

## 4. 目标架构

```text
┌─────────────────────────────┐
│ ChatPage 输入气泡            │
│  [🎙 录音] → 16k mono WAV    │
└──────────────┬──────────────┘
               │ POST /asr (multipart)
               ▼
┌─────────────────────────────┐
│ services/asr  :8102          │
│ FastAPI + faster-whisper     │
│ base / int8 / CPU            │
│ GET /health  POST /asr       │
└──────────────┬──────────────┘
               │ { text, language, duration_ms, latency_ms }
               ▼
┌─────────────────────────────┐
│ ChatPage 输入框（可编辑）      │
│ 用户确认后 → /api/v1/chat     │
└──────────────┬──────────────┘
               ▼
        现有 Agent / TTS / Live2D 链路不变
```

### 4.1 为什么单独开 sidecar

- ASR 模型/依赖与 API 主进程隔离，崩溃不影响记账；
- 可独立换 faster-whisper / SenseVoice / Vosk；
- 不把模型文件打进 API 镜像；
- 与现有 `services/inference :8100`、`services/tts :8101` 保持同一模式；
- 后续可替换为流式 WebSocket 服务，前端协议可渐进升级。

---

## 5. API 设计草案

### 5.1 `GET /health`

```json
{
  "status": "ok",
  "engine": "faster-whisper",
  "model": "base",
  "device": "cpu",
  "compute_type": "int8",
  "language": "zh"
}
```

模型未加载/加载失败时返回 `503` 或 `status: "error"`，前端隐藏/禁用麦克风。

### 5.2 `POST /asr`

`multipart/form-data`：

| 字段       | 类型   | 必填 | 说明                    |
| ---------- | ------ | ---- | ----------------------- |
| `audio`    | file   | 是   | 16kHz 单声道 WAV，PCM16 |
| `language` | string | 否   | 默认 `zh`               |
| `prompt`   | string | 否   | 可选上下文（本期不用）  |

响应：

```json
{
  "text": "午餐花了三十八元",
  "language": "zh",
  "duration_ms": 3200,
  "latency_ms": 850,
  "segments": [{ "start_ms": 0, "end_ms": 3200, "text": "午餐花了三十八元" }]
}
```

限制：

- 时长 ≤ 60s；
- 文件 ≤ 10MB；
- 仅接受 `audio/wav`；其他格式 `415`；
- 空音频/纯静音返回 `text: ""`，前端回退不插入；
- 超时 `504`，模型未就绪 `503`。

### 5.3 错误码

| HTTP | 场景                | 前端行为                         |
| ---- | ------------------- | -------------------------------- |
| 400  | 音频格式/参数错误   | 提示重试                         |
| 413  | 超过时长/大小       | 提示缩短录音                     |
| 415  | 非 WAV              | 前端保证格式，理论不出现         |
| 503  | 模型/sidecar 未就绪 | 提示“语音暂不可用”，保留文字输入 |
| 504  | 转写超时            | 提示重试                         |

---

## 6. 前端交互设计

### 6.1 录音入口

放在 ChatPage 底部输入气泡的 actions 区，与「发送」并列：

```text
[🎙] 说一句…                         [收起] [发送]
```

- **点击开始**，再点击停止（不做按住说话，避免移动端滚动冲突）；
- 录音中：红色/青柠脉冲 + 计时 `00:05` + 「取消」；
- 停止后进入「转写中…」，显示 spinner/波形；
- 转写完成：文本插入输入框，输入框保持展开，光标在末尾，用户可编辑；
- **不自动发送**；
- 录音中再次点击麦克风 = 停止并转写；
- 录音中切换到其他 Tab / 页面隐藏 = 取消并释放麦克风。

### 6.2 状态机

```text
idle
 → requesting（申请麦克风）
 → recording（录音，Live2D listening）
 → transcribing（上传/转写，Live2D thinking）
 → editing（文本回填，idle）
 → send（现有聊天）
```

失败：

```text
requesting → denied → idle（提示权限）
recording → cancel → idle
transcribing → error → idle（保留文字输入）
```

### 6.3 Live2D 状态

- 录音：新增 `listening` 状态，头部微倾/看向用户；
- 转写：`thinking`；
- 播放 TTS：`talking`；
- 不改变现有 idle 呼吸/缩放逻辑；
- 若不想扩展状态，第一版可用 `thinking` 代替 listening，但建议加 `listening`。

### 6.4 与 TTS 的关系

- 开始录音前 **停止当前 TTS**，避免麦克风收到自己的声音；
- 录音/转写期间禁用 TTS 自动播放；
- 转写结果发送后，正常走 TTS 回复；
- 麦克风权限只在实际点击时申请，不在页面加载时申请。

### 6.5 移动端

- 输入气泡已用 `visualViewport` 处理键盘偏移；
- 录音时收起键盘，避免遮挡计时/按钮；
- 页面隐藏（切后台/切 Tab）自动取消录音；
- 权限拒绝时显示可关闭提示，不反复弹窗。

---

## 7. 音频采集方案

### 7.1 推荐：WebAudio PCM + 前端 WAV 编码

- `getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })`
- `AudioContext` + `AudioWorklet` 采集 Float32；
- 下采样到 16kHz；
- 前端编码 PCM16 WAV（`utils/wav.ts`）；
- 停止后一次性 `FormData` 上传。

优点：

- 不依赖服务端 ffmpeg；
- 采样率/声道可控，Whisper 友好；
- 后续可复用同一 PCM 流做流式。

备选：

- Safari 旧版不支持 AudioWorklet 时回退 `ScriptProcessorNode`；
- 仍不行则回退 `MediaRecorder`（webm/opus），sidecar 需 ffmpeg 解码；本期不作为默认。

### 7.2 录音参数

| 项       | 值                                            |
| -------- | --------------------------------------------- |
| 采样率   | 16000 Hz                                      |
| 声道     | 1                                             |
| 位深     | 16-bit PCM                                    |
| 最长     | 60s                                           |
| 静音处理 | 前端 RMS 低于阈值持续 1.5s 可自动停止（可选） |

---

## 8. 后端 sidecar 设计

### 8.1 目录

```text
services/asr/
  app.py
  requirements.txt
  README.md
  .venv/            # 本地，gitignore
```

### 8.2 依赖

```text
fastapi
uvicorn[standard]
faster-whisper
```

模型：

```text
tools/models/asr/faster-whisper-base/   # 本地，gitignore
```

不提交权重；README 提供下载命令 / HuggingFace 镜像说明。

### 8.3 启动

```bash
pnpm dev:asr
# 或
services/asr/.venv/Scripts/python.exe -m uvicorn services.asr.app:app --port 8102
```

`scripts/start-asr.mjs` 复用 `start-tts.mjs` 的 venv/model 查找逻辑。

### 8.4 推理

- 懒加载模型（首次请求），health 可返回 loading；
- `vad_filter=True`，减少静音幻觉；
- `beam_size=5`，`language="zh"`，`condition_on_previous_text=False`（避免重复）；
- 单请求串行或信号量限流（CPU 上并发 1）；
- 临时文件只在内存/临时目录，请求结束删除。

---

## 9. 配置与环境

`.env.example` 增加：

```env
# ASR sidecar
ASR_ENABLED=true
ASR_BASE_URL=http://127.0.0.1:8102
VITE_ASR_URL=http://127.0.0.1:8102
ASR_MODEL=base
ASR_DEVICE=cpu
ASR_COMPUTE_TYPE=int8
ASR_LANGUAGE=zh
ASR_MAX_SECONDS=60
# ASR_MODEL_PATH=tools/models/asr/faster-whisper-base
```

前端：

- `VITE_ASR_URL` 默认 `http://127.0.0.1:8102`；
- `VITE_ASR_ENABLED` 控制麦克风按钮显隐，便于回滚；
- 生产建议经 API 网关反向代理，不直接暴露 sidecar。

---

## 10. 实现路径

### Phase 0：契约与骨架（0.5 天）

- 本规划评审通过；
- 确定基线模型、交互方式、隐私口径；
- 创建 `feat/asr-baseline` 分支；
- 增加 sidecar 目录与配置占位（不接前端）。

### Phase 1：ASR sidecar（0.5–1 天）

- `services/asr/app.py`：`/health`、`/asr`；
- 加载 faster-whisper base；
- 音频校验、时长/大小限制、错误码；
- `scripts/start-asr.mjs` + `pnpm dev:asr`；
- curl / 生成 WAV 验证。

### Phase 2：前端录音与回填（1–1.5 天）

- `api/asr.ts`：上传与错误映射；
- `hooks/useAudioRecorder.ts`：权限、录音、停止、取消、页面隐藏；
- `utils/wav.ts`：PCM16 WAV 编码；
- ChatPage 输入气泡增加麦克风、计时、转写状态；
- 转写文本回填，用户编辑后发送；
- Live2D `listening` 状态（可选但推荐）。

### Phase 3：联调与验收（0.5–1 天）

- 桌面 Chrome / 移动 Chrome；
- 权限拒绝、无麦克风、sidecar down、超时、静音；
- 录音中切 Tab/切后台；
- TTS 播放中开始录音；
- 3 条中文短句验收；
- 文档与已知限制。

### Phase 4（不在本期）：流式 / 升级

- sherpa-onnx + SenseVoiceSmall 流式；
- VAD 自动断句、边说边出字；
- 扬声器回声消除/打断；
- 模型热切换（base / SenseVoice / Vosk）。

预计本期 **2–3 个开发日**（不含模型下载等待）。

---

## 11. 测试与验收

### 11.1 自动化

- `packages`/sidecar 单元：
  - 音频时长/大小校验；
  - 空音频、静音、超时错误映射；
  - WAV 编码器（PCM16、采样率、声道）；
  - 前端录音状态机（mock getUserMedia / MediaRecorder）。
- 集成：
  - 用 Piper 生成一段中文 WAV → `/asr` → 断言非空文本；
  - sidecar 未启动时前端降级。
- CI 不跑真实麦克风；sidecar 集成测试标记为 `manual`/本地脚本。

### 11.2 手工验收

| #   | 操作                             | 预期                                   |
| --- | -------------------------------- | -------------------------------------- |
| 1   | 点击麦克风，说「午餐花了三十八」 | 转写含“午餐/38/三十八”之一，回填输入框 |
| 2   | 说「这个月还剩多少预算」         | 回填后可发送，Agent 正确回答           |
| 3   | 说「打车二十」                   | 回填并记账                             |
| 4   | 拒绝麦克风权限                   | 提示，文字输入仍可用                   |
| 5   | 停止 sidecar 后点击麦克风        | 提示语音不可用，文字输入仍可用         |
| 6   | 录音中切换 Tab/切后台            | 录音取消，麦克风释放                   |
| 7   | TTS 播放中开始录音               | TTS 停止，无回声                       |
| 8   | 录音 61s                         | 自动停止/提示超限                      |

### 11.3 性能目标（baseline）

- 5s 中文音频，CPU int8 转写 ≤ 2.5s（不含首次模型加载）；
- 首次加载 ≤ 10s（模型已在本地）；
- 失败不影响文字聊天；
- 不以 WER 作为本期硬指标，记录样本人工评估。

---

## 12. 隐私与安全

- 麦克风权限只在用户点击后申请；
- 录音仅在内存中，转写完成即释放；
- sidecar 不持久化音频/文本，日志不打印内容；
- 不上传云端；
- 前端显示录音状态，用户可随时取消；
- 生产环境启用 HTTPS；
- `/asr` 限制大小/时长，防止滥用；
- 模型文件不入仓，`.env` 不入仓。

---

## 13. 风险与应对

| 风险                     | 影响            | 应对                                          |
| ------------------------ | --------------- | --------------------------------------------- |
| base 中文准确率不足      | 金额/分类识别错 | 转写可编辑；下一阶段换 SenseVoiceSmall        |
| 静音/噪声幻觉            | 插入无关文本    | VAD filter + 前端 RMS 静音检测 + 空文本不插入 |
| CPU 与 TTS/BGE 争抢      | 延迟升高        | ASR 串行、限流；必要时独立进程/低优先级       |
| 浏览器权限/HTTPS         | 无法录音        | localhost 开发；生产 HTTPS；权限提示          |
| Safari AudioWorklet 兼容 | 录音失败        | ScriptProcessor/MediaRecorder 回退            |
| 模型下载网络             | 无法启动        | 提供镜像/本地模型目录说明                     |
| 移动端键盘/切后台        | 录音中断        | visualViewport + visibilitychange 取消        |
| 许可证                   | 商用风险        | base MIT；SenseVoice 权重按模型卡/许可核实    |

---

## 14. 文件级变更清单（待开发）

```text
services/asr/app.py                 # 新增 sidecar
services/asr/requirements.txt       # 新增
services/asr/README.md              # 新增
scripts/start-asr.mjs               # 新增
apps/web/src/api/asr.ts             # 新增
apps/web/src/hooks/useAudioRecorder.ts
apps/web/src/utils/wav.ts
apps/web/src/pages/ChatPage.tsx     # 麦克风/状态/回填
apps/web/src/live2d/Live2DStage.tsx # listening（可选）
apps/web/src/hooks/useSpeech.ts     # 录音前停止 TTS
.env.example                        # ASR 配置
package.json                        # dev:asr
docs/asr-baseline-plan.md           # 本文档
```

不改：

- `apps/api` 路由与 DB schema；
- `packages/agent` 协议；
- TTS 服务协议。

---

## 15. 需要评审确认的点

1. **基线模型**：确认使用 faster-whisper base；还是直接上 SenseVoiceSmall？
2. **交互**：点击开始/停止（推荐）还是按住说话？
3. **回填策略**：转写后只回填、用户编辑再发送（推荐）；还是自动发送？
4. **Live2D**：是否新增 `listening` 状态，还是复用 `thinking`？
5. **隐私**：确认音频不落库、不落盘、不打日志；
6. **范围**：确认本期不做流式/唤醒词/云端 ASR。

---

## 16. 参考

- [faster-whisper](https://github.com/SYSTRAN/faster-whisper)（MIT）
- [Vosk models](https://alphacephei.com/vosk/models)（Apache-2.0；small-cn-0.22 42MB）
- [SenseVoice](https://github.com/FunAudioLLM/SenseVoice)（代码 MIT；权重按 FunASR Model License）
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)（Apache-2.0）
- [whisper.cpp](https://github.com/ggml-org/whisper.cpp)（MIT）
- [FunASR](https://github.com/modelscope/FunASR)（MIT）
