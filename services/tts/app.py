"""Piper TTS sidecar for E-diot.

独立进程，避免把 ONNX 模型/音频合成塞进 API 主进程：
  POST /tts  { "text": "..." }  ->  audio/wav
  GET  /health                  ->  模型与采样率

启动：
  services/tts/.venv/Scripts/python.exe -m uvicorn services.tts.app:app --port 8101
"""

from __future__ import annotations

import io
import os
import wave
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

DEFAULT_VOICE = "tools/models/piper/zh_CN-huayan-medium.onnx"


class TtsRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)


@lru_cache(maxsize=1)
def get_voice():
    from piper import PiperVoice

    model_path = Path(os.environ.get("PIPER_VOICE_PATH", DEFAULT_VOICE))
    if not model_path.is_file():
        raise RuntimeError(
            f"Piper voice not found: {model_path}. "
            "Download zh_CN-huayan-medium.onnx + .onnx.json under tools/models/piper/."
        )
    return PiperVoice.load(str(model_path))


app = FastAPI(title="E-diot TTS", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict[str, object]:
    try:
        voice = get_voice()
        return {
            "status": "ok",
            "engine": "piper",
            "sample_rate": voice.config.sample_rate,
            "voice": os.environ.get("PIPER_VOICE_PATH", DEFAULT_VOICE),
        }
    except Exception as error:  # noqa: BLE001 - health 需要把加载错误返回给调用方
        return {"status": "error", "detail": str(error)}


@app.post("/tts")
def tts(request: TtsRequest) -> Response:
    try:
        voice = get_voice()
    except Exception as error:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(error)) from error

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        voice.synthesize_wav(request.text, wav)
    return Response(content=buffer.getvalue(), media_type="audio/wav")
