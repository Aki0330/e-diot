#!/usr/bin/env node
/**
 * 启动 Piper TTS sidecar（开发用）：`pnpm dev:tts`
 *
 * - Python 优先用 services/tts/.venv；
 * - voice 优先用 tools/models/piper/zh_CN-huayan-medium.onnx；
 * - 监听 127.0.0.1:8101，与前端 VITE_TTS_URL 对齐。
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const venvPython = join(repoRoot, "services", "tts", ".venv", "Scripts", "python.exe");
const python = existsSync(venvPython)
  ? venvPython
  : process.platform === "win32"
    ? "python"
    : "python3";
const voicePath = join(repoRoot, "tools", "models", "piper", "zh_CN-huayan-medium.onnx");
const port = process.env["TTS_PORT"] ?? "8101";

console.log(`[tts] python: ${python}`);
console.log(`[tts] voice : ${process.env["PIPER_VOICE_PATH"] ?? voicePath}`);
console.log(`[tts] port  : ${port}`);

const child = spawn(
  python,
  ["-m", "uvicorn", "services.tts.app:app", "--host", "127.0.0.1", "--port", port],
  {
    cwd: repoRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      PIPER_VOICE_PATH: process.env["PIPER_VOICE_PATH"] ?? voicePath,
      PYTHONUNBUFFERED: "1",
    },
  },
);

child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
