#!/usr/bin/env node
/**
 * 启动本地 ASR sidecar（开发用）：`pnpm dev:asr`
 *
 * - Python 优先用 services/asr/.venv；
 * - 模型默认 tools/models/asr/faster-whisper-base；
 * - 监听 127.0.0.1:8102，与前端 VITE_ASR_URL 对齐。
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const venvPython = join(repoRoot, "services", "asr", ".venv", "Scripts", "python.exe");
const python = existsSync(venvPython)
  ? venvPython
  : process.platform === "win32"
    ? "python"
    : "python3";
const modelPath = join(repoRoot, "tools", "models", "asr", "faster-whisper-base");
const port = process.env["ASR_PORT"] ?? "8102";

console.log(`[asr] python: ${python}`);
console.log(`[asr] model : ${process.env["ASR_MODEL_PATH"] ?? modelPath}`);
console.log(`[asr] port  : ${port}`);

const child = spawn(
  python,
  ["-m", "uvicorn", "services.asr.app:app", "--host", "127.0.0.1", "--port", port],
  {
    cwd: repoRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      ASR_PROVIDER: process.env["ASR_PROVIDER"] ?? "local",
      ASR_MODEL_PATH: process.env["ASR_MODEL_PATH"] ?? modelPath,
      ASR_MODEL: process.env["ASR_MODEL"] ?? "base",
      ASR_DEVICE: process.env["ASR_DEVICE"] ?? "cpu",
      ASR_COMPUTE_TYPE: process.env["ASR_COMPUTE_TYPE"] ?? "int8",
      ASR_LANGUAGE: process.env["ASR_LANGUAGE"] ?? "zh",
      ASR_MAX_SECONDS: process.env["ASR_MAX_SECONDS"] ?? "60",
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
