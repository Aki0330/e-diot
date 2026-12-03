/**
 * 前端 TTS 客户端：调用独立 Piper sidecar。
 *
 * 默认 http://127.0.0.1:8101；可通过 VITE_TTS_URL 覆盖。
 * 生产环境建议由 API 网关反向代理，避免直接暴露 sidecar。
 */
const baseUrl = String(import.meta.env.VITE_TTS_URL ?? "http://127.0.0.1:8101").replace(/\/$/, "");

export async function synthesizeSpeech(text: string): Promise<Blob> {
  const response = await fetch(`${baseUrl}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`TTS 失败：HTTP ${response.status}${detail === "" ? "" : ` ${detail}`}`);
  }
  return response.blob();
}
