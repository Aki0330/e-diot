import { useEffect, useRef, useState } from "react";

export type Live2DStatus = "idle" | "thinking" | "talking";

interface CoreModel {
  getParameterIndex(id: string): number;
  setParameterValueByIndex(index: number, value: number): void;
}

interface Live2DModelLike {
  readonly width: number;
  readonly height: number;
  readonly anchor: { set(x: number, y: number): void };
  readonly position: { set(x: number, y: number): void };
  readonly scale: { set(x: number, y?: number): void };
  readonly internalModel: { readonly coreModel: CoreModel };
}

interface PixiAppLike {
  readonly view: HTMLCanvasElement;
  readonly stage: { addChild(child: unknown): void };
  readonly renderer: { resize(width: number, height: number): void };
  readonly ticker: { add(callback: () => void): void; readonly deltaMS: number };
  destroy(removeView?: boolean, options?: { children?: boolean }): void;
}

interface PixiLike {
  Application: new (options: {
    backgroundAlpha: number;
    antialias: boolean;
    autoStart: boolean;
    width: number;
    height: number;
  }) => PixiAppLike;
  live2d: {
    Live2DModel: { from(url: string): Promise<Live2DModelLike> };
  };
}

declare global {
  interface Window {
    PIXI?: PixiLike;
  }
}

const MODEL_URL = "/live2d/arch-chan/arch-chan.model3.json";
const VENDOR_SCRIPTS = [
  "/live2d/vendor/pixi.min.js",
  "/live2d/vendor/live2dcubismcore.min.js",
  "/live2d/vendor/cubism4.min.js",
];

let vendorPromise: Promise<void> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing !== null) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`加载失败：${src}`));
    document.head.appendChild(script);
  });
}

async function ensureVendor(): Promise<void> {
  if (window.PIXI?.live2d !== undefined) return;
  vendorPromise ??= (async () => {
    for (const src of VENDOR_SCRIPTS) await loadScript(src);
  })();
  await vendorPromise;
}

export interface Live2DStageProps {
  readonly status: Live2DStatus;
  readonly className?: string;
}

/**
 * 对话页的 Live2D 陪伴舞台。
 *
 * 只负责渲染 + 简单状态，不碰聊天/TTS；TTS 播放时由父组件传 status="talking"，
 * 这里做简单的嘴巴开合，不做音频振幅/viseme。
 */
export function Live2DStage({ status, className }: Live2DStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const modelRef = useRef<Live2DModelLike | null>(null);
  const statusRef = useRef<Live2DStatus>(status);
  const mouthRef = useRef(0);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    let disposed = false;
    let app: PixiAppLike | null = null;
    let observer: ResizeObserver | null = null;
    const host = hostRef.current;
    if (host === null) return;

    void (async () => {
      try {
        await ensureVendor();
        if (disposed || !host.isConnected) return;
        const pixi = window.PIXI;
        if (pixi === undefined) throw new Error("PIXI 未加载");

        const rect = host.getBoundingClientRect();
        app = new pixi.Application({
          backgroundAlpha: 0,
          antialias: true,
          autoStart: true,
          width: Math.max(rect.width, 1),
          height: Math.max(rect.height, 1),
        });
        app.view.className = "live2d-canvas";
        host.appendChild(app.view);

        const model = await pixi.live2d.Live2DModel.from(MODEL_URL);
        if (disposed) {
          app.destroy(true, { children: true });
          return;
        }
        model.anchor.set(0.5, 0.5);
        app.stage.addChild(model);
        modelRef.current = model;

        const fit = (): void => {
          if (app === null) return;
          const width = Math.max(host.clientWidth, 1);
          const height = Math.max(host.clientHeight, 1);
          app.renderer.resize(width, height);
          model.scale.set(1);
          const scale = Math.min(width / model.width, height / model.height) * 0.94;
          model.scale.set(scale);
          model.position.set(width / 2, height / 2);
        };
        observer = new ResizeObserver(fit);
        observer.observe(host);
        fit();

        const setParam = (id: string, value: number): void => {
          try {
            const core = model.internalModel.coreModel;
            const index = core.getParameterIndex(id);
            if (index >= 0) core.setParameterValueByIndex(index, value);
          } catch {
            // 参数缺失时保持可运行
          }
        };

        app.ticker.add(() => {
          if (disposed) return;
          const t = performance.now() / 1000;
          setParam("ParamAngleX", Math.sin(t * 0.65) * 5);
          setParam("ParamAngleY", Math.cos(t * 0.5) * 3);
          setParam("ParamAngleZ", Math.sin(t * 0.4) * 2);
          setParam("ParamBodyAngleZ", Math.sin(t * 0.55) * 3);
          setParam("ParamEyeBallX", Math.sin(t * 0.8) * 0.25);
          const target = statusRef.current === "talking" ? 0.45 + 0.45 * Math.sin(t * 12) : 0;
          mouthRef.current += (target - mouthRef.current) * 0.3;
          setParam("ParamMouthOpenY", mouthRef.current);
        });
        setPhase("ready");
      } catch {
        if (!disposed) setPhase("error");
      }
    })();

    return () => {
      disposed = true;
      observer?.disconnect();
      modelRef.current = null;
      app?.destroy(true, { children: true });
      host.replaceChildren();
    };
  }, []);

  return (
    <div className={`live2d-stage${className === undefined ? "" : ` ${className}`}`} ref={hostRef}>
      {phase === "loading" && (
        <div className="live2d-stage-note" role="status">
          正在加载形象…
        </div>
      )}
      {phase === "error" && (
        <div className="live2d-stage-note" role="status">
          形象暂时不可用
          <span>文字对话不受影响</span>
        </div>
      )}
    </div>
  );
}
