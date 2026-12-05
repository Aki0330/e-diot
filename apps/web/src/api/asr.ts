export interface AsrSegment {
  readonly start_ms: number;
  readonly end_ms: number;
  readonly text: string;
}

export interface AsrResult {
  readonly text: string;
  readonly language: string;
  readonly duration_ms: number;
  readonly latency_ms: number;
  readonly provider: "local" | "cloud";
  readonly model: string;
  readonly segments?: readonly AsrSegment[];
}

const baseUrl = String(import.meta.env.VITE_ASR_URL ?? "http://127.0.0.1:8102").replace(/\/$/, "");

export async function transcribeAudio(
  audio: Blob,
  options: { readonly signal?: AbortSignal } = {},
): Promise<AsrResult> {
  const response = await fetch(`${baseUrl}/asr?language=zh`, {
    method: "POST",
    headers: { "Content-Type": "audio/wav" },
    body: audio,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`语音转写失败：HTTP ${response.status}${detail === "" ? "" : ` ${detail}`}`);
  }
  return (await response.json()) as AsrResult;
}
