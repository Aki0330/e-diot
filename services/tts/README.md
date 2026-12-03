# E-diot TTS sidecar（Piper）

独立的本地 TTS 服务，默认端口 `8101`。与 `services/inference`（BGE embedding/rerank）分开，避免模型和依赖互相污染。

## 安装

需要 Python 3.10–3.12。

```powershell
D:\python3.11.4\python.exe -m venv services\tts\.venv
services\tts\.venv\Scripts\python.exe -m pip install -r services\tts\requirements.txt
```

## 下载中文 voice

`zh_CN-huayan-medium`（Piper voices，具体 voice 许可见模型卡/`onnx.json`）：

```powershell
New-Item -ItemType Directory -Force tools\models\piper
# huggingface 不可达时可用镜像
curl.exe -L -o tools\models\piper\zh_CN-huayan-medium.onnx `
  https://hf-mirror.com/rhasspy/piper-voices/resolve/main/zh/zh_CN/huayan/medium/zh_CN-huayan-medium.onnx
curl.exe -L -o tools\models\piper\zh_CN-huayan-medium.onnx.json `
  https://hf-mirror.com/rhasspy/piper-voices/resolve/main/zh/zh_CN/huayan/medium/zh_CN-huayan-medium.onnx.json
```

模型文件不提交仓库（`tools/models/` 已忽略）。

## 启动

```powershell
pnpm dev:tts
# 或
services\tts\.venv\Scripts\python.exe -m uvicorn services.tts.app:app --host 127.0.0.1 --port 8101
```

## 接口

```bash
curl http://127.0.0.1:8101/health
curl -X POST http://127.0.0.1:8101/tts -H "Content-Type: application/json" -d "{\"text\":\"你好，今天午饭花了三十八元\"}" -o reply.wav
```

前端通过 `VITE_TTS_URL` 指向该服务（默认 `http://127.0.0.1:8101`）；生产环境建议经 API 网关反向代理，避免把 sidecar 直接暴露到公网。
