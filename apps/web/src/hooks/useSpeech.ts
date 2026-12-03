import { useCallback, useEffect, useRef, useState } from "react";

import { synthesizeSpeech } from "../api/tts.js";

export interface SpeechController {
  readonly speaking: boolean;
  readonly speak: (text: string) => Promise<void>;
  readonly stop: () => void;
}

/**
 * Piper TTS 播放 + 浏览器语音兜底。
 *
 * 只负责“说”，不负责 UI 状态；调用方用 speaking 推导 idol/thinking/talking。
 */
export function useSpeech(): SpeechController {
  const [speaking, setSpeaking] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const stop = useCallback((): void => {
    if (audioRef.current !== null) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (urlRef.current !== null) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, []);

  const speakBrowser = useCallback((text: string): void => {
    const synth = window.speechSynthesis;
    if (synth === undefined) {
      setSpeaking(true);
      timerRef.current = window.setTimeout(
        () => setSpeaking(false),
        Math.min(6000, 800 + text.length * 90),
      );
      return;
    }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "zh-CN";
    utterance.rate = 1.02;
    utterance.pitch = 1;
    const zh = synth.getVoices().find((voice) => voice.lang.toLowerCase().startsWith("zh"));
    if (zh !== undefined) utterance.voice = zh;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    synth.speak(utterance);
  }, []);

  const speak = useCallback(
    async (text: string): Promise<void> => {
      stop();
      setSpeaking(true);
      try {
        const blob = await synthesizeSpeech(text);
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        const finish = (): void => {
          if (audioRef.current === audio) audioRef.current = null;
          if (urlRef.current === url) {
            URL.revokeObjectURL(url);
            urlRef.current = null;
          }
          setSpeaking(false);
        };
        audio.onended = finish;
        audio.onerror = finish;
        await audio.play();
      } catch {
        speakBrowser(text);
      }
    },
    [speakBrowser, stop],
  );

  useEffect(() => () => stop(), [stop]);

  return { speaking, speak, stop };
}
