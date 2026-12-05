# E-diot ASR sidecar（faster-whisper base）

本地批式 ASR：浏览器按住说话 → 松开 → 16kHz 单声道 WAV → `POST /asr` → 最终文本。

- 默认端口：`8102`
- Provider：`local`（faster-whisper base / int8 / CPU）
- 不做流式、不做唤醒词、不调用云端
- 音频只在请求内存中处理，不落库/不落盘

## 安装

需要 Python 3.10–3.12。

```powershell
python -m venv services\asr\.venv
services\asr\.venv\Scripts\python.exe -m pip install -r services\asr\requirements.txt
services\asr\.venv\Scripts\python.exe -m pip install -r services\asr\requirements-dev.txt
```

## 下载模型

`Systran/faster-whisper-base`（约 145MB，MIT）：

```powershell
New-Item -ItemType Directory -Force tools\models\asr\faster-whisper-base
$base = "https://hf-mirror.com/Systran/faster-whisper-base/resolve/main"
foreach ($file in @("config.json", "model.bin", "tokenizer.json", "vocabulary.txt")) {
  curl.exe -L --fail -o "tools\models\asr\faster-whisper-base\$file" "$base/$file"
}
```

模型不提交仓库（`tools/models/` 已忽略）。

## 启动

```powershell
pnpm dev:asr
# 或
services\asr\.venv\Scripts\python.exe -m uvicorn services.asr.app:app --host 127.0.0.1 --port 8102
```

## 接口

```bash
curl http://127.0.0.1:8102/health

curl -X POST "http://127.0.0.1:8102/asr?language=zh" \
  -H "Content-Type: audio/wav" \
  --data-binary "@reply.wav"
```

请求体是 **raw WAV**（不是 multipart），避免 `UploadFile` 隐式写临时文件。  
`/asr` 只接受 16kHz / 单声道 / PCM16，最大 60s / 10MB。

响应：

```json
{
  "text": "午餐花了三十八元",
  "language": "zh",
  "duration_ms": 3200,
  "latency_ms": 850,
  "provider": "local",
  "model": "base",
  "segments": []
}
```

## 测试

```powershell
services\asr\.venv\Scripts\python.exe -m pytest services\asr -q
```

Mock 测试不需要模型；真实模型 e2e 用 `curl` 或前端按住说话验证。

## 隐私

- 不写数据库 / 对象存储 / 临时 WAV；
- 日志不打印音频或转写文本；
- 云端 provider 仅保留接口，不启用；启用前必须单独做隐私告知与开关。
