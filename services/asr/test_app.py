"""Mock-first tests for the ASR HTTP contract.

Real model e2e lives in the manual smoke script; CI only runs these contract
tests without downloading a model.
"""

from __future__ import annotations

import io
import wave

from fastapi.testclient import TestClient

from services.asr.app import create_app
from services.asr.providers import AsrInputError, AsrResult, AsrSegment


def make_wav(duration_ms: int = 1000, sample_rate: int = 16_000) -> bytes:
    frames = int(sample_rate * duration_ms / 1000)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(b"\x00\x00" * frames)
    return buffer.getvalue()


class FakeProvider:
    name = "local"
    model = "base"
    device = "cpu"
    compute_type = "int8"

    def describe(self) -> dict[str, str]:
        return {
            "provider": self.name,
            "engine": "fake",
            "model": self.model,
            "device": self.device,
            "compute_type": self.compute_type,
        }

    def transcribe(self, audio: bytes, language: str) -> AsrResult:
        if not audio:
            raise AsrInputError("音频为空")
        return AsrResult(
            text="午餐花了三十八元",
            language=language,
            duration_ms=1000,
            latency_ms=12,
            provider=self.name,
            model=self.model,
            segments=[AsrSegment(start_ms=0, end_ms=1000, text="午餐花了三十八元")],
        )


def client() -> TestClient:
    return TestClient(create_app(provider=FakeProvider()))


def test_health() -> None:
    response = client().get("/health")
    assert response.status_code == 200
    assert response.json()["provider"] == "local"
    assert response.json()["model"] == "base"


def test_asr_returns_text() -> None:
    response = client().post(
        "/asr?language=zh",
        content=make_wav(),
        headers={"Content-Type": "audio/wav"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["text"] == "午餐花了三十八元"
    assert body["provider"] == "local"
    assert body["segments"][0]["start_ms"] == 0


def test_rejects_wrong_content_type() -> None:
    response = client().post("/asr", content=b"not audio", headers={"Content-Type": "text/plain"})
    assert response.status_code == 415


def test_rejects_empty_body() -> None:
    response = client().post("/asr", content=b"", headers={"Content-Type": "audio/wav"})
    assert response.status_code == 400


def test_rejects_oversized_body() -> None:
    response = client().post(
        "/asr",
        content=b"\x00" * (10 * 1024 * 1024 + 1),
        headers={"Content-Type": "audio/wav"},
    )
    assert response.status_code == 413
