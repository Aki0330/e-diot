# e-diot 技术架构与使用流程

> 版本：v1.0.1 · 依据当前 `main` 分支代码结构整理  
> 图：`docs/architecture/e-diot-architecture.svg` / `.png`

## 1. 产品定位

e-diot 是「会记账、会提醒、会陪聊」的智能记账应用：用户用自然语言说一句，系统完成交易记录、预算检查、查账、记忆沉淀与主动关怀；前端以虚拟人作为对话页主体，语音由本地 Piper TTS 生成，语音输入由本地 faster-whisper ASR 转写。

## 2. 产品能力

| 能力       | 用户价值                               | 主要入口               |
| ---------- | -------------------------------------- | ---------------------- |
| 对话记账   | 说一句就记一笔，自动识别金额/分类/时间 | AI 助手 / 移动端对话   |
| 预算管理   | 总额、分类额度、超支与 50/80/100% 提醒 | 预算页 / Agent         |
| 账单与总览 | 流水、分类占比、近 7 日趋势、生活洞察  | 总览 / 账单            |
| 记忆       | 偏好、目标、习惯、边界，确认后参与回复 | 记忆页 / Agent 上下文  |
| 主动关怀   | 预算超支、接近预算、长期未记账提醒     | 调度器 → 会话消息      |
| 知识问答   | 记账规则/省钱建议等 RAG 检索与引用     | MCP `knowledge_search` |
| 数字人陪伴 | Live2D 状态、TTS 语音、气泡对话        | 对话页                 |

## 3. 技术分层

### 体验层

- 桌面 Web：React 19 + Vite + TypeScript，左侧主导航，沉浸式虚拟人对话。
- 移动端 `#/m`：同一套代码，4 个 Tab、安全区、键盘避让。
- Live2D：PixiJS + Cubism Core，Arch-chan（CC0）默认，鲸鱼娘（CC BY-NC-SA，非商用）可切换。
- 语音：按住说话 → 16k WAV → 本地 ASR `:8102` → 回填输入框；Piper `/tts` → Web Audio 播放。

### 接口层（BFF）

- `apps/api`：Fastify 5，REST `/api/v1`，OpenAPI `/docs`，同源托管 `apps/web/dist`。
- JWT HS256 + refresh token、bcrypt 密码、用户归属/禁用校验。
- zod 契约、统一 `AppError`（保留旧前端依赖的 `detail`，新增 `code`）。

### Agent 编排

- `packages/agent`：
  - 上下文：最近 12 条消息、已确认记忆 Top 8、persona、预算状态；
  - 意图解析：JSON mode + zod + 兜底；
  - 路由/Graph：记账、预算分配、查预算、查账单、闲聊；
  - 业务节点：`writeTransaction` / `writeBudget` / `checkBudget` / `generateResponse` / `advice`；
  - `graph_path` 可追踪，节点失败有固定文案兜底；
  - LLM Client 走 OpenAI-compatible 接口（DeepSeek），用户级 base_url/key 只落库。

### 服务与集成

- `apps/mcp`：MCP Server `:8001`，预算工具、BMI、Tavily 搜索、`knowledge_search`。
- `packages/knowledge` + `services/inference`：
  - BGE-M3 dense + sparse；
  - Milvus hybrid（0.7 / 0.3）→ reranker；
  - Python inference `:8100`；
  - knowledge 不可用时降级为空引用，不阻塞聊天。
- `services/tts`：Piper `:8101`，`zh_CN-huayan-medium`，`POST /tts` 返回 WAV；失败回退 Web Speech。
- `services/asr`：`:8102`，`POST /asr`，faster-whisper base int8 CPU；`AsrProvider` 接口预留云端替换，本期本地优先。

### 数据层

- PostgreSQL 16：`users`、`transactions`、`budgets`、`user_settings`、`chat_sessions`、`chat_messages`、`memories`、`proactive_events`。
- Drizzle ORM + 迁移 `0000–0004`；金额统一 BigInt「分」。
- Milvus 2.4：RAG 向量集合，可选依赖。
- 本地资源：Live2D 模型、Piper voice、音频缓存，不入库/不入仓。

## 4. 使用流程

```text
登录/注册
  → 说一句 / 提问（文字，或 ASR 转写）
  → 意图解析（JSON + zod）
  → 执行工具（交易 / 预算 / 记忆 / 知识）
  → 生成回复（自然语言 + 引用 / 预算提醒）
  → Piper TTS + Live2D talking
  → 会话 / 记忆 / 主动关怀回流
```

关键闭环：

1. **记录**：「午饭 38」→ 解析为交易 → 写库 → 检查预算 → 回复 + 语音。
2. **查询**：「这个月还剩多少预算」→ 读预算/流水 → 生成回答。
3. **预算**：「餐饮 2000、交通 500」→ 校验总额 → MERGE 分配 → 超支提醒。
4. **知识**：知识型问题 → MCP `knowledge_search` → BGE-M3 → Milvus → rerank → 引用。
5. **主动关怀**：调度器每 60s 检查 → 预算/不活跃规则 → 写入会话 → 前端主动消息。
6. **记忆**：对话中提取待确认记忆 → 用户确认 → 后续回复按优先级注入。

## 5. 当前边界

- ASR 已接本地 faster-whisper base（批式）；云端 provider 仅预留、未启用。
- Live2D 默认 Arch-chan（CC0）；鲸鱼娘模型为非商用，商用前需替换。
- Milvus / inference 为可选依赖，知识库关闭时聊天降级。
- 历史会话详情暂不返回 citations（当前回复气泡有引用）。
- TTS 使用 Piper 中文 voice，可替换 CosyVoice / GPT-SoVITS。

## 6. 代码映射

| 架构块        | 代码                                                                                    |
| ------------- | --------------------------------------------------------------------------------------- |
| Web 壳 / 路由 | `apps/web/src/App.tsx`、`mobile/MobileApp.tsx`                                          |
| 沉浸式对话    | `apps/web/src/pages/ChatPage.tsx`、`pages.css`                                          |
| Live2D        | `apps/web/src/live2d/Live2DStage.tsx`、`apps/web/public/live2d/`                        |
| 语音          | `apps/web/src/hooks/useSpeech.ts`、`api/tts.ts`、`services/tts/`                        |
| ASR           | `services/asr/`、`apps/web/src/api/asr.ts`、`hooks/useAudioRecorder.ts`、`utils/wav.ts` |
| API           | `apps/api/src/routes/`、`plugins/`、`services/`                                         |
| Agent         | `packages/agent/src/`                                                                   |
| MCP           | `apps/mcp/src/`                                                                         |
| RAG           | `packages/knowledge/src/`、`services/inference/`                                        |
| 数据          | `packages/db/src/schema/`、`migrations/`                                                |
| CI / 交付     | `.github/workflows/ci.yml`、`docker-compose.yaml`                                       |
