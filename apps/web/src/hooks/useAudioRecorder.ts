import { useCallback, useEffect, useRef, useState } from "react";

import { encodeWav, resample } from "../utils/wav.js";

interface UseAudioRecorderOptions {
  readonly maxSeconds?: number;
  readonly onAutoStop?: (audio: Blob) => void;
}

export interface AudioRecorder {
  readonly recording: boolean;
  readonly starting: boolean;
  readonly elapsedMs: number;
  readonly error: string;
  readonly start: () => Promise<void>;
  readonly stop: () => Promise<Blob | null>;
  readonly cancel: () => void;
  readonly clearError: () => void;
}

/**
 * Press-and-hold PCM recorder.
 *
 * Uses WebAudio + ScriptProcessor for broad Safari support. Audio never leaves
 * memory until the caller uploads it; there is no MediaRecorder file/persistence.
 */
export function useAudioRecorder(options: UseAudioRecorderOptions = {}): AudioRecorder {
  const maxSeconds = options.maxSeconds ?? 60;
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState("");

  const streamRef = useRef<MediaStream | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const stopRequestedRef = useRef(false);
  const activeRef = useRef(false);
  const onAutoStopRef = useRef(options.onAutoStop);

  useEffect(() => {
    onAutoStopRef.current = options.onAutoStop;
  }, [options.onAutoStop]);

  const cleanup = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    processorRef.current?.disconnect();
    sourceRef.current?.disconnect();
    processorRef.current = null;
    sourceRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = contextRef.current;
    contextRef.current = null;
    if (context !== null && context.state !== "closed") void context.close();
    chunksRef.current = [];
    activeRef.current = false;
    setRecording(false);
    setStarting(false);
  }, []);

  const stop = useCallback((): Promise<Blob | null> => {
    if (!activeRef.current) {
      stopRequestedRef.current = true;
      return Promise.resolve(null);
    }
    activeRef.current = false;
    stopRequestedRef.current = false;
    const chunks = chunksRef.current;
    const context = contextRef.current;
    const sampleRate = context?.sampleRate ?? 16_000;
    cleanup();
    if (chunks.length === 0) return Promise.resolve(null);
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const merged = new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    return Promise.resolve(encodeWav(resample(merged, sampleRate), 16_000));
  }, [cleanup]);

  const cancel = useCallback((): void => {
    stopRequestedRef.current = true;
    cleanup();
  }, [cleanup]);

  const start = useCallback(async (): Promise<void> => {
    if (activeRef.current || starting) return;
    setError("");
    setStarting(true);
    stopRequestedRef.current = false;
    try {
      if (navigator.mediaDevices?.getUserMedia === undefined) {
        throw new Error("当前浏览器不支持麦克风录音");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (stopRequestedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        setStarting(false);
        return;
      }
      const context = new AudioContext({ sampleRate: 16_000 });
      await context.resume();
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const silent = context.createGain();
      silent.gain.value = 0;
      processor.onaudioprocess = (event) => {
        if (!activeRef.current) return;
        chunksRef.current.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      };
      source.connect(processor);
      processor.connect(silent);
      silent.connect(context.destination);

      streamRef.current = stream;
      contextRef.current = context;
      sourceRef.current = source;
      processorRef.current = processor;
      activeRef.current = true;
      startedAtRef.current = performance.now();
      setStarting(false);
      setRecording(true);
      setElapsedMs(0);
      timerRef.current = window.setInterval(() => {
        const elapsed = performance.now() - startedAtRef.current;
        setElapsedMs(elapsed);
        if (elapsed >= maxSeconds * 1000) {
          void stop().then((blob) => {
            if (blob !== null) onAutoStopRef.current?.(blob);
          });
        }
      }, 100);
    } catch (cause) {
      cleanup();
      const message =
        cause instanceof DOMException && cause.name === "NotAllowedError"
          ? "麦克风权限被拒绝，请在浏览器设置中允许"
          : cause instanceof Error
            ? cause.message
            : "无法启动麦克风";
      setError(message);
    }
  }, [cleanup, maxSeconds, starting, stop]);

  useEffect(() => () => cleanup(), [cleanup]);

  return {
    recording,
    starting,
    elapsedMs,
    error,
    start,
    stop,
    cancel,
    clearError: () => setError(""),
  };
}
