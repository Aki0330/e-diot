# ASR 基线能力规划（评审稿）

> 状态：**Implemented on `feat/asr-baseline` / 待合并评审**  
> 分支：`docs/asr-baseline-plan`（规划）→ `feat/asr-baseline`（实现）  
> 基线版本：`main@b371385`  
> 目标：本期先用轻量基线模型跑通「语音输入 → 转写 → 回填对话框 → 发送给 Agent」的完整链路，不做流式、唤醒词、云端 ASR 或模型训练。
>
> 已确认：**faster-whisper base（int8/CPU）**、**按住说话**、**转写后编辑再发送**、**不新增 Live2D listening 状态**、**本地 ASR 默认，但保留云端 provider 通道**、**音频不落库/不落盘**。

---

## 0. 决策记录

| 决策     | 结论                                                                |
| -------- | ------------------------------------------------------------------- |
| 基线模型 | **faster-whisper base，int8，CPU**；本期不做 GPU 依赖               |
| 录音交互 | **按住说话**，松开结束并转写；不做点击开始/再点击停止               |
| 转写结果 | **回填输入框，用户编辑后发送**；不自动发送                          |
| Live2D   | **不新增 `listening` 状态**；录音时保持 idle，转写时 thinking       |
| 部署形态 | **本地 ASR 默认**；前端契约固定，sidecar 内部 provider 可替换为云端 |
| 隐私     | 音频不落库/不落盘；只有用户发送后的文本按普通 chat message 入库     |

### 实施状态（本分支）

- 已实现本地 `services/asr`（faster-whisper base / int8 / CPU）；
- 已实现 ChatPage 按住说话、16k WAV 编码、转写回填、错误降级；
- 已通过 249 个前端/仓库测试 + 5 个 ASR mock 测试；
- 已用 Chrome 假麦克风 + 中文 WAV 做浏览器 e2e：按住 2s → 松开 → 输入框回填，不自动发送；
- 待评审/合并后进入 main。

---

## 1. 目标与范围

### 1.1 本期目标

1. 在对话页输入气泡旁增加「按住说话」入口；
2. 浏览器采集 16kHz 单声道音频，停止录音后上传本地 ASR sidecar；
3. sidecar 用 **faster-whisper base（int8/CPU）** 转写中文；
4. 转写结果回填到输入框，用户可编辑后发送；
5. 发送后继续走现有 `/api/v1/chat`、Piper TTS、Live2D 状态链路；
6. 失败、无麦克风、权限拒绝、sidecar 不可用时，文字输入始终可用。

### 1.2 本期不做

- 实时流式转写 / 边说边出字；
- 唤醒词、声纹、说话人分离；
- **本期不接云端 ASR**；但架构上保留 provider 通道（见 §4.2），后续可替换；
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
│  [🎙 按住] → 16k mono WAV    │
└──────────────┬──────────────┘
               │ POST /asr（稳定契约）
               ▼
┌─────────────────────────────┐
│ ASR Router / Provider 接口   │
│  provider = local | cloud    │
│  统一 AsrResult              │
└───────┬──────────────┬──────┘
        ▼              ▼
┌──────────────┐  ┌─────────────────┐
│ Local ASR    │  │ Cloud ASR        │
│ :8102        │  │ 后续接入          │
│ faster-whisper│ │ 服务端持有 key    │
│ base/int8/CPU│  │ 显式开关 + 告知   │
└──────┬───────┘  └─────────────────┘
       │ { text, language, duration_ms, latency_ms, provider }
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

### 4.2 Provider 演进通道（本期本地，后续可云端）

前端只依赖稳定的 `POST /asr` 契约，不感知底层是本地还是云端：

```ts
interface AsrProvider {
  transcribe(audio: Uint8Array, language: string): Promise<AsrResult>;
}

interface AsrResult {
  text: string;
  language: string;
  durationMs: number;
  latencyMs: number;
  provider: "local" | "cloud";
  model: string;
}
```

- 本期实现 `LocalFasterWhisperProvider`；
- 后续可加 `CloudAsrProvider`（Azure / Google / OpenAI / 阿里云等），只替换 provider，不改前端；
- 生产建议 Browser → API 网关 `/api/v1/asr` → ASR router → provider；本地开发可直连 `:8102`，协议相同；
- 云端 key **只放服务端**，不进浏览器；
- `ASR_PROVIDER=local` 为默认；`cloud` 必须显式开启；
- 不做“自动 fallback 到云端”：本地失败默认提示，避免在用户不知情时把音频发出去；
- 云端模式若启用，必须单独做隐私告知/开关（本期不启用）。

---

## 5. API 设计草案

### 5.1 `GET /health`

```json
{
  "status": "ok",
  "provider": "local",
  "engine": "faster-whisper",
  "model": "base",
  "device": "cpu",
  "compute_type": "int8",
  "language": "zh"
}
```

模型未加载/加载失败时返回 `503` 或 `status: "error"`，前端隐藏/禁用麦克风。

### 5.2 `POST /asr`

请求体是 **raw `audio/wav`**（不是 multipart；避免 `UploadFile` 隐式落盘）：

```http
POST /asr?language=zh
Content-Type: audio/wav

<16kHz mono PCM16 WAV bytes>
```

| 参数       | 位置  | 必填 | 说明                    |
| ---------- | ----- | ---- | ----------------------- |
| `language` | query | 否   | 默认 `zh`               |
| body       | body  | 是   | 16kHz 单声道 WAV，PCM16 |

响应：

```json
{
  "text": "午餐花了三十八元",
  "language": "zh",
  "duration_ms": 3200,
  "latency_ms": 850,
  "provider": "local",
  "model": "base",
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

- **按住麦克风说话，松开结束并转写**（不做点击开始/再点击停止）；
- 录音中：红色/青柠脉冲 + 计时 `00:05` + 「取消」；
- 松开后进入「转写中…」，显示 spinner/波形；
- 转写完成：文本插入输入框，输入框保持展开，光标在末尾，用户可编辑；
- **不自动发送**；
- 录音中手指/鼠标移出按钮或按 Esc = 取消，不转写；
- 录音中切换到其他 Tab / 页面隐藏 = 取消并释放麦克风；
- 键盘可达：按钮聚焦时按住 Space/Enter 等价于按住说话，松开结束。

### 6.2 状态机

```text
idle
 → requesting（申请麦克风）
 → recording（按住录音，Live2D 保持 idle）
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

- **不新增 `listening` 状态**；
- 录音：保持当前 `idle`，由输入区负责录音计时/脉冲反馈；
- 转写：`thinking`；
- 播放 TTS：`talking`；
- 不改变现有 idle 呼吸/缩放逻辑。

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
ASR_PROVIDER=local
ASR_BASE_URL=http://127.0.0.1:8102
VITE_ASR_URL=http://127.0.0.1:8102
ASR_MODEL=base
ASR_DEVICE=cpu
ASR_COMPUTE_TYPE=int8
ASR_LANGUAGE=zh
ASR_MAX_SECONDS=60
# ASR_MODEL_PATH=tools/models/asr/faster-whisper-base
# 云端 provider 的 key 只放服务端，本期不启用
# ASR_CLOUD_PROVIDER=
# ASR_CLOUD_API_KEY=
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
- 不修改 Live2D 状态机（录音保持 idle，转写用 thinking）。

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

| #   | 操作                                   | 预期                                   |
| --- | -------------------------------------- | -------------------------------------- |
| 1   | 按住麦克风，说「午餐花了三十八」，松开 | 转写含“午餐/38/三十八”之一，回填输入框 |
| 2   | 说「这个月还剩多少预算」               | 回填后可发送，Agent 正确回答           |
| 3   | 说「打车二十」                         | 回填并记账                             |
| 4   | 拒绝麦克风权限                         | 提示，文字输入仍可用                   |
| 5   | 停止 sidecar 后按住麦克风              | 提示语音不可用，文字输入仍可用         |
| 6   | 录音中切换 Tab/切后台                  | 录音取消，麦克风释放                   |
| 7   | TTS 播放中开始录音                     | TTS 停止，无回声                       |
| 8   | 录音 61s                               | 自动停止/提示超限                      |

### 11.3 性能目标（baseline）

- 5s 中文音频，CPU int8 转写 ≤ 2.5s（不含首次模型加载）；
- 首次加载 ≤ 10s（模型已在本地）；
- 失败不影响文字聊天；
- 不以 WER 作为本期硬指标，记录样本人工评估。

---

## 12. 隐私与安全

### 12.1 “音频不落库 / 不落盘”具体指什么

这里指 **应用层不持久化音频**，具体口径：

- **不落库**：不写 PostgreSQL / Redis / Milvus，不写 `chat_messages` 附件，不把音频或转写文本写入任何业务表；
- **不落盘**：sidecar 不写 `uploads/`、不写临时 WAV、不写对象存储；请求体在内存中处理，返回后释放；
- **浏览器侧**：录音 Blob / ArrayBuffer 只在内存，不写 IndexedDB、localStorage、CacheStorage；取消或完成后 `revokeObjectURL`；
- **日志**：只记录状态码、耗时、音频字节数/时长，不打印音频内容、转写文本或请求体；
- **不上云**：不调用第三方 ASR API，模型在本机 sidecar 运行；
- **用户发送后**：只有用户确认并发送的**文本**会作为普通 chat message 入库；音频仍然不入库。

### 12.2 工程上需要特别处理的点

- FastAPI `UploadFile` 默认可能把大文件 spool 到临时目录；本期改为 `request.stream()` 读入内存 + 上限校验，避免隐式落盘；
- 反向代理可能缓存请求体；生产需关闭 body 缓存，或经 API 网关流式转发；
- 不开启 ASR 请求体 debug 日志/APM 采样；
- 音频只在 `/asr` 请求生命周期内存在，异常路径也要在 `finally` 释放。

### 12.3 边界说明

“不落盘”是应用层承诺，无法绝对控制操作系统 swap、崩溃转储、浏览器磁盘缓存、网络抓包或代理缓冲。若验收要求更严格，需要额外关闭 swap、启用磁盘加密，并在网关层确认无 body 缓存。

### 12.4 云端 provider 的额外约束（本期不启用）

- 默认 `ASR_PROVIDER=local`，音频不出本机；
- 若未来启用 `cloud`，必须在 UI 明确告知“音频将发送到第三方”，并单独取得用户同意；
- 云端 key 只放服务端，不下发浏览器；
- 不做“本地失败自动切云端”，避免用户在不知情时音频出境；
- 云端模式的隐私政策、数据保留期、跨境传输需单独评审。

### 12.4 其他

- 麦克风权限只在用户按住/点击时申请；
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
services/asr/providers.py           # AsrProvider + local provider（预留 cloud）
services/asr/requirements.txt       # 新增
services/asr/README.md              # 新增
scripts/start-asr.mjs               # 新增
apps/web/src/api/asr.ts             # 新增
apps/web/src/hooks/useAudioRecorder.ts
apps/web/src/utils/wav.ts
apps/web/src/pages/ChatPage.tsx     # 麦克风/状态/回填
apps/web/src/hooks/useSpeech.ts     # 录音前停止 TTS
.env.example                        # ASR 配置
package.json                        # dev:asr
docs/asr-baseline-plan.md           # 本文档
```

不改：

- `apps/web/src/live2d/Live2DStage.tsx`（不新增 listening）；
- `apps/api` 路由与 DB schema；
- `packages/agent` 协议；
- TTS 服务协议。

---

## 15. 评审确认记录

| 决策     | 结论                                                            |
| -------- | --------------------------------------------------------------- |
| 基线模型 | **faster-whisper base，int8，CPU**                              |
| 录音交互 | **按住说话**；松开结束并转写，不做点击开始/再点击停止           |
| 转写结果 | **回填输入框，用户编辑后发送**；不自动发送                      |
| Live2D   | **不新增 `listening`**；录音 idle，转写 thinking                |
| 部署形态 | **本地 ASR 默认**；`AsrProvider` 接口预留云端替换，前端契约不变 |
| 隐私     | 应用层音频不落库/不落盘；用户发送的文本按普通 chat message 入库 |
| 范围     | 本期不做流式 / 唤醒词 / 云端 ASR；定义见 §16                    |

仍需评审确认：

1. 是否接受 faster-whisper base 的短句准确率作为本期基线；
2. 是否接受“按住说话”在移动端长按的交互（含键盘 Space/Enter 等价操作）；
3. 是否接受应用层“不落盘”的边界说明（§12.3）。

---

## 16. 术语说明

### 16.1 流式 ASR（Streaming ASR）

- **本期**：批式。用户按住说完、松开后，整段 WAV 一次性上传，sidecar 返回一条最终文本。
- **流式**：录音过程中按小块持续上传，服务器/端侧不断返回**中间结果**，屏幕上边说边出字；需要 WebSocket/流式 HTTP、VAD 断句、局部结果修正、打断处理。
- 本期不做，所以没有“边说边出字”，只有松开后的“转写中… → 最终文本”。

### 16.2 唤醒词（Wake Word）

- 类似“小账小账”“Hey Siri”：麦克风常开，持续在本地监听一个关键词，命中后才开始正式录音。
- 需要后台常驻音频、低功耗关键词模型、误唤醒控制、隐私提示；移动浏览器后台限制也会影响。
- 本期不做，麦克风只在用户按住按钮时开启。

### 16.3 云端 ASR（Cloud ASR）

- 把音频上传到第三方服务（Azure Speech、Google STT、OpenAI Whisper API、阿里云/火山引擎等），由云端返回文本。
- 优点是无需本地模型/算力；缺点是网络依赖、按量计费、音频离开本机、隐私与合规评估。
- 本期不做，使用本机 `services/asr` + faster-whisper，音频不出本机。

### 16.4 VAD（Voice Activity Detection）

- 检测“有没有人在说话”，用于裁掉静音、自动断句、减少 Whisper 在静音上的幻觉。
- 本期只在 sidecar 内使用 `vad_filter=True`（可选），不做前端流式 VAD。

### 16.5 批式 ASR（本期）

- 一次录音 = 一个完整音频文件 = 一次 `/asr` 请求 = 一条最终文本；
- 实现简单、易测试、对 CPU 友好，适合先跑通记账对话。

---

## 17. 参考

- [faster-whisper](https://github.com/SYSTRAN/faster-whisper)（MIT）
- [Vosk models](https://alphacephei.com/vosk/models)（Apache-2.0；small-cn-0.22 42MB）
- [SenseVoice](https://github.com/FunAudioLLM/SenseVoice)（代码 MIT；权重按 FunASR Model License）
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)（Apache-2.0）
- [whisper.cpp](https://github.com/ggml-org/whisper.cpp)（MIT）
- [FunASR](https://github.com/modelscope/FunASR)（MIT）
