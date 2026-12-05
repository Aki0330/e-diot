import { describe, expect, it } from "vitest";

import { encodeWav, resample } from "./wav.js";

describe("encodeWav", () => {
  it("writes a valid mono 16-bit PCM WAV header", async () => {
    const blob = encodeWav(new Float32Array([0, -1, 1]), 16_000);
    expect(blob.type).toBe("audio/wav");
    expect(blob.size).toBe(44 + 3 * 2);

    const view = new DataView(await blob.arrayBuffer());
    const text = (offset: number, length: number): string =>
      String.fromCharCode(...new Uint8Array(view.buffer, offset, length));
    expect(text(0, 4)).toBe("RIFF");
    expect(text(8, 4)).toBe("WAVE");
    expect(text(12, 4)).toBe("fmt ");
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(24, true)).toBe(16_000);
  });

  it("clamps samples to the PCM16 range", async () => {
    const view = new DataView(await encodeWav(new Float32Array([-2, 2])).arrayBuffer());
    expect(view.getInt16(44, true)).toBe(-0x8000);
    expect(view.getInt16(46, true)).toBe(0x7fff);
  });
});

describe("resample", () => {
  it("returns 16k samples from a 48k buffer", () => {
    const input = new Float32Array(48_000).fill(0.25);
    const output = resample(input, 48_000, 16_000);
    expect(output.length).toBe(16_000);
    expect(output[0]).toBeCloseTo(0.25);
  });

  it("keeps the input when rates match", () => {
    const input = new Float32Array([0.1, 0.2]);
    expect(resample(input, 16_000)).toBe(input);
  });
});
