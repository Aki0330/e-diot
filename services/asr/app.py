"""Local ASR sidecar.

    GET  /health  -> provider/model status
    POST /asr     -> raw audio/wav body, returns one final transcript

Raw body (not multipart) is intentional: it avoids UploadFile's implicit
spool-to-disk behavior and keeps audio in memory for the request lifetime.
"""

from __future__ import annotations

import asyncio
import os
from dataclasses import asdict
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from .providers import AsrInputError, AsrProvider, LocalFasterWhisperProvider

MAX_BYTES = 10 * 1024 * 1024
MAX_SECONDS = int(os.environ.get("ASR_MAX_SECONDS", "60"))
DEFAULT_MODEL_PATH = "tools/models/asr/faster-whisper-base"
DEFAULT_LANGUAGE = os.environ.get("ASR_LANGUAGE", "zh")


def create_provider() -> AsrProvider:
    provider = os.environ.get("ASR_PROVIDER", "local").strip().lower()
    if provider != "local":
        # Never silently send audio to a cloud provider.
        raise RuntimeError(f"ASR_PROVIDER={provider!r} is not enabled in this phase")
    model_path = Path(os.environ.get("ASR_MODEL_PATH", DEFAULT_MODEL_PATH))
    if not model_path.is_dir():
        raise RuntimeError(
            f"ASR model not found: {model_path}. "
            "Download Systran/faster-whisper-base under tools/models/asr/."
        )
    return LocalFasterWhisperProvider(
        str(model_path),
        model_name=os.environ.get("ASR_MODEL", "base"),
        device=os.environ.get("ASR_DEVICE", "cpu"),
        compute_type=os.environ.get("ASR_COMPUTE_TYPE", "int8"),
        max_seconds=MAX_SECONDS,
    )


def create_app(provider: AsrProvider | None = None) -> FastAPI:
    app = FastAPI(title="E-diot ASR", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )
    asr_provider = provider

    def get_provider() -> AsrProvider:
        nonlocal asr_provider
        if asr_provider is None:
            asr_provider = create_provider()
        return asr_provider

    @app.get("/health")
    def health() -> dict[str, object]:
        try:
            return {"status": "ok", **get_provider().describe()}
        except Exception as error:  # noqa: BLE001 - health must report load/config errors
            return {"status": "error", "detail": str(error)}

    @app.post("/asr")
    async def asr(request: Request) -> dict[str, object]:
        content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
        if content_type not in {"audio/wav", "audio/x-wav", "application/octet-stream"}:
            raise HTTPException(status_code=415, detail="Content-Type 必须是 audio/wav")

        buffer = bytearray()
        async for chunk in request.stream():
            if len(buffer) + len(chunk) > MAX_BYTES:
                raise HTTPException(status_code=413, detail="音频不能超过 10MB")
            buffer.extend(chunk)

        language = request.query_params.get("language", DEFAULT_LANGUAGE).strip() or "zh"
        if not buffer:
            raise HTTPException(status_code=400, detail="音频为空")
        try:
            result = await asyncio.wait_for(
                asyncio.to_thread(get_provider().transcribe, bytes(buffer), language),
                timeout=120,
            )
        except AsrInputError as error:
            raise HTTPException(status_code=error.status_code, detail=str(error)) from error
        except asyncio.TimeoutError as error:
            raise HTTPException(status_code=504, detail="ASR 转写超时") from error
        except HTTPException:
            raise
        except Exception as error:  # noqa: BLE001 - map model errors to a stable 503
            raise HTTPException(status_code=503, detail=f"ASR 暂不可用：{error}") from error

        return asdict(result)

    return app


app = create_app()
