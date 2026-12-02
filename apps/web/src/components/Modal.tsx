import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export interface ModalProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly onClose: () => void;
  readonly onConfirm: () => Promise<void>;
  readonly confirmLabel?: string;
}

/** 点遮罩或按 Escape 关闭；确认失败时保留表单和可读的错误提示。 */
export function Modal({ title, children, onClose, onConfirm, confirmLabel = "确认" }: ModalProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const opener = document.activeElement;
    const background: HTMLElement[] = [];
    // 手机框内保留原有遮罩位置，同时隔离框内外的背景控件。
    let layer = sheet.parentElement;
    while (layer?.parentElement && layer.id !== "root") {
      const parent = layer.parentElement;
      for (const sibling of parent.children) {
        if (sibling !== layer && sibling instanceof HTMLElement && !sibling.inert) {
          sibling.inert = true;
          background.push(sibling);
        }
      }
      layer = parent;
    }
    const field = sheet.querySelector<HTMLElement>(
      ".modal-body :is(input, select, textarea):enabled",
    );
    (field ?? sheet).focus({ preventScroll: true });
    return () => {
      for (const element of background) element.inert = false;
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
    if (event.key !== "Tab") return;
    const sheet = event.currentTarget;
    const controls = Array.from(
      sheet.querySelectorAll<HTMLElement>(
        "button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], [tabindex]",
      ),
    ).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === sheet)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  const confirm = async (): Promise<void> => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await onConfirm();
      if (sheetRef.current) onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal-sheet"
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeys}
      >
        <button type="button" className="modal-close" aria-label="关闭弹窗" onClick={onClose}>
          ✕
        </button>
        <h3 id={titleId}>{title}</h3>
        <div className="modal-body">{children}</div>
        {error !== null && (
          <p className="modal-error" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="btn-primary btn-block"
          style={{ marginTop: 16 }}
          aria-disabled={busy}
          onClick={() => void confirm()}
        >
          {busy ? "处理中…" : confirmLabel}
        </button>
      </div>
    </div>
  );
}
