import { afterEach, describe, expect, it, vi } from "vitest";

import { transcribeAudio } from "./asr.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("transcribeAudio", () => {
  it("posts raw WAV to the ASR sidecar", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            text: "午餐花了三十八元",
            language: "zh",
            duration_ms: 1000,
            latency_ms: 20,
            provider: "local",
            model: "base",
            segments: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await transcribeAudio(new Blob(["wav"], { type: "audio/wav" }));
    expect(result.text).toContain("午餐");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/asr?language=zh");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "Content-Type": "audio/wav" });
  });

  it("surfaces sidecar errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("bad audio", { status: 415 }))),
    );
    await expect(transcribeAudio(new Blob(["bad"]))).rejects.toThrow("415");
  });
});
