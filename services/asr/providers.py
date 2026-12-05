"""ASR provider abstraction.

The HTTP contract is intentionally provider-agnostic: a future cloud provider
can be added behind the same `POST /asr` response shape without changing the
web client.
"""

from __future__ import annotations

import io
import time
import wave
from dataclasses import dataclass
from threading import Lock
from typing import Protocol


class AsrInputError(ValueError):
    """Invalid client audio (maps to HTTP 4xx)."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class AsrSegment:
    start_ms: int
    end_ms: int
    text: str


@dataclass(frozen=True)
class AsrResult:
    text: str
    language: str
    duration_ms: int
    latency_ms: int
    provider: str
    model: str
    segments: list[AsrSegment]


class AsrProvider(Protocol):
    name: str
    model: str
    device: str
    compute_type: str

    def describe(self) -> dict[str, str]: ...

    def transcribe(self, audio: bytes, language: str) -> AsrResult: ...


def validate_wav(audio: bytes, max_seconds: int = 60) -> int:
    """Validate PCM WAV and return duration in milliseconds.

    The browser always sends 16 kHz mono PCM16 so the sidecar does not need
    ffmpeg or a temporary file.
    """
    if not audio:
        raise AsrInputError("音频为空")
    try:
        with wave.open(io.BytesIO(audio), "rb") as handle:
            channels = handle.getnchannels()
            sample_width = handle.getsampwidth()
            sample_rate = handle.getframerate()
            frames = handle.getnframes()
    except (wave.Error, EOFError) as error:
        raise AsrInputError("音频不是有效的 WAV 文件", 415) from error

    if channels != 1:
        raise AsrInputError("只支持单声道音频", 415)
    if sample_width != 2:
        raise AsrInputError("只支持 16-bit PCM 音频", 415)
    if sample_rate != 16_000:
        raise AsrInputError("只支持 16kHz 采样率", 415)

    duration_ms = round(frames * 1000 / sample_rate)
    if duration_ms <= 0:
        raise AsrInputError("音频时长必须大于 0")
    if duration_ms > max_seconds * 1000:
        raise AsrInputError(f"音频不能超过 {max_seconds} 秒", 413)
    return duration_ms


class LocalFasterWhisperProvider:
    """Local faster-whisper implementation.

    Model loading is lazy and serialized because CPU inference is the
    bottleneck; this also keeps `/health` responsive before the first request.
    """

    name = "local"
    device = "cpu"
    compute_type = "int8"

    def __init__(
        self,
        model_path: str,
        *,
        model_name: str = "base",
        device: str = "cpu",
        compute_type: str = "int8",
        max_seconds: int = 60,
    ) -> None:
        self.model = model_name
        self.device = device
        self.compute_type = compute_type
        self._model_path = model_path
        self._max_seconds = max_seconds
        self._engine = None
        self._lock = Lock()

    def describe(self) -> dict[str, str]:
        return {
            "provider": self.name,
            "engine": "faster-whisper",
            "model": self.model,
            "device": self.device,
            "compute_type": self.compute_type,
        }

    def _load(self):
        if self._engine is not None:
            return self._engine
        from faster_whisper import WhisperModel

        self._engine = WhisperModel(
            self._model_path,
            device=self.device,
            compute_type=self.compute_type,
        )
        return self._engine

    def transcribe(self, audio: bytes, language: str) -> AsrResult:
        duration_ms = validate_wav(audio, self._max_seconds)
        started = time.perf_counter()
        with self._lock:
            engine = self._load()
            segments, _info = engine.transcribe(
                io.BytesIO(audio),
                language=language or "zh",
                beam_size=5,
                vad_filter=True,
                condition_on_previous_text=False,
            )
            raw_segments = list(segments)

        normalized = [
            AsrSegment(
                start_ms=round(segment.start * 1000),
                end_ms=round(segment.end * 1000),
                text=segment.text.strip(),
            )
            for segment in raw_segments
            if segment.text.strip() != ""
        ]
        text = "".join(segment.text for segment in normalized).strip()
        latency_ms = round((time.perf_counter() - started) * 1000)
        return AsrResult(
            text=text,
            language=language or "zh",
            duration_ms=duration_ms,
            latency_ms=latency_ms,
            provider=self.name,
            model=self.model,
            segments=normalized,
        )


class CloudAsrProvider:
    """Placeholder for the future cloud channel.

    Deliberately not implemented in this phase: no audio may leave the device
    unless the deployment explicitly opts in, configures server-side keys, and
    provides the privacy notice described in docs/asr-baseline-plan.md.
    """

    name = "cloud"
    model = "not-configured"
    device = "remote"
    compute_type = "remote"

    def describe(self) -> dict[str, str]:
        return {
            "provider": self.name,
            "engine": "cloud",
            "model": self.model,
            "device": self.device,
            "compute_type": self.compute_type,
        }

    def transcribe(self, _audio: bytes, _language: str) -> AsrResult:
        raise RuntimeError("Cloud ASR provider is not configured in this phase")
