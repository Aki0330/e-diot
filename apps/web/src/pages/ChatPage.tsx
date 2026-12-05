import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { api } from "../api/client.js";
import { transcribeAudio } from "../api/asr.js";
import type { ChatResponse, CitationItem, ChatSessionDetail, SessionItem } from "../api/types.js";
import { useToast } from "../components/Toast.js";
import { useAudioRecorder } from "../hooks/useAudioRecorder.js";
import { useSpeech } from "../hooks/useSpeech.js";
import { Live2DStage, type AvatarModel, type Live2DStatus } from "../live2d/Live2DStage.js";
import { INTENT_LABELS, formatContent } from "../utils/format.js";

const CATEGORY_LABELS: Record<string, string> = {
  category_rule: "分类规则",
  saving_advice: "省钱建议",
};

function citationCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

const AVATAR_STATUS_LABEL: Record<Live2DStatus, string> = {
  idle: "待机",
  thinking: "思考中",
  talking: "说话中",
};

const USER_BUBBLE_MS = 4000;

interface ChatMessage {
  readonly role: "user" | "assistant";
  readonly content: string;
  readonly intentType?: string | null;
  readonly graphPath?: string | null;
  readonly messageId?: number;
  readonly isProactive?: boolean;
  readonly citations?: readonly CitationItem[];
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "更早";
  const diff = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (diff <= 0) return "今天";
  if (diff === 1) return "昨天";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function timeLabel(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function replyDuration(text: string): number {
  return Math.min(30_000, 3000 + Math.ceil(text.length / 20) * 1000);
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function initialModel(): AvatarModel {
  if (typeof window === "undefined") return "arch";
  const fromQuery = new URLSearchParams(window.location.search).get("model");
  if (fromQuery === "whale" || fromQuery === "arch") return fromQuery;
  return window.localStorage.getItem("cb_avatar_model") === "whale" ? "whale" : "arch";
}

interface MessageBodyProps {
  readonly message: ChatMessage;
  readonly feedbackDone: Record<number, string>;
  readonly onFeedback: (
    messageId: number | undefined,
    value: "helpful" | "inaccurate" | "mute",
  ) => void;
}

function MessageBody({ message, feedbackDone, onFeedback }: MessageBodyProps) {
  return (
    <div className="immersive-message-body">
      {message.isProactive === true && (
        <div className="immersive-message-meta">
          <span className="badge amber tiny">主动消息</span>
        </div>
      )}
      <div
        className="immersive-message-text"
        dangerouslySetInnerHTML={{ __html: formatContent(message.content) }}
      />
      {message.role === "assistant" && message.intentType && message.graphPath && (
        <div className="msg-trace">
          {INTENT_LABELS[message.intentType] ?? message.intentType} · {message.graphPath}
        </div>
      )}
      {message.role === "assistant" &&
        message.citations !== undefined &&
        message.citations.length > 0 && (
          <div className="immersive-citations">
            <div className="immersive-citations-title">📚 知识库来源</div>
            {message.citations.map((citation, index) => (
              <div className="immersive-citation" key={index}>
                <span>
                  来源[{index + 1}] · {citationCategoryLabel(citation.category)} · 相关度{" "}
                  {citation.score.toFixed(4)}
                </span>
                <p>
                  {citation.content.length > 120
                    ? `${citation.content.slice(0, 120)}…`
                    : citation.content}
                </p>
                {citation.tags.length > 0 && <small>🏷️ {citation.tags.join(" / ")}</small>}
              </div>
            ))}
          </div>
        )}
      {message.isProactive === true && message.messageId !== undefined && (
        <div className="immersive-feedback">
          {feedbackDone[message.messageId] !== undefined ? (
            <span className="profile-hint">
              已反馈：
              {feedbackDone[message.messageId] === "mute"
                ? "暂停提醒"
                : feedbackDone[message.messageId] === "inaccurate"
                  ? "不准确"
                  : "有帮助"}
            </span>
          ) : (
            <>
              <button
                className="memory-btn"
                onClick={() => onFeedback(message.messageId, "helpful")}
              >
                有帮助
              </button>
              <button
                className="memory-btn"
                onClick={() => onFeedback(message.messageId, "inaccurate")}
              >
                不准确
              </button>
              <button className="memory-btn" onClick={() => onFeedback(message.messageId, "mute")}>
                暂时别提醒
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export interface ChatPageProps {
  readonly active: boolean;
  readonly sidebarCollapsed: boolean;
  /** 移动端由 MobileApp 显式指定，避免 #/m 在桌面浏览器里被视口宽度误判 */
  readonly layout?: "desktop" | "mobile";
  /** 记账/预算类消息后让数据页失效 */
  readonly onDataChanged: () => void;
}

/** 对话页：虚拟人主界面 + 气泡输入/回复 + 历史会话。 */
export function ChatPage({ active, onDataChanged, layout = "desktop" }: ChatPageProps) {
  const toast = useToast();
  const [sessions, setSessions] = useState<readonly SessionItem[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [inputOpen, setInputOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyDetail, setHistoryDetail] = useState(false);
  const [feedbackDone, setFeedbackDone] = useState<Record<number, string>>({});
  const [ttsOn, setTtsOn] = useState(true);
  const [model, setModel] = useState<AvatarModel>(initialModel);
  const [userBubble, setUserBubble] = useState<string | null>(null);
  const [replyBubble, setReplyBubble] = useState<ChatMessage | null>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [asrState, setAsrState] = useState<"idle" | "transcribing">("idle");
  const [asrError, setAsrError] = useState("");
  const [holdOutside, setHoldOutside] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const userTimerRef = useRef<number | null>(null);
  const replyTimerRef = useRef<number | null>(null);

  const { speaking, speak, stop } = useSpeech();

  const transcribe = useCallback(async (audio: Blob): Promise<void> => {
    setAsrState("transcribing");
    setAsrError("");
    try {
      const result = await transcribeAudio(audio);
      const text = result.text.trim();
      if (text === "") {
        setAsrError("没有听清，再试一次");
        return;
      }
      setInput((prev) => (prev.trim() === "" ? text : `${prev} ${text}`));
      setInputOpen(true);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } catch (cause) {
      setAsrError(cause instanceof Error ? cause.message : "语音转写失败");
    } finally {
      setAsrState("idle");
    }
  }, []);

  const {
    recording: recordingAudio,
    starting: startingAudio,
    elapsedMs: recordingElapsed,
    error: recorderError,
    start: startRecording,
    stop: stopRecording,
    cancel: cancelRecording,
    clearError: clearRecorderError,
  } = useAudioRecorder({ onAutoStop: (audio) => void transcribe(audio) });

  const avatarStatus: Live2DStatus = speaking
    ? "talking"
    : sending || asrState === "transcribing"
      ? "thinking"
      : "idle";
  const asrEnabled = String(import.meta.env.VITE_ASR_ENABLED ?? "true") !== "false";
  const canUseMic =
    asrEnabled &&
    typeof navigator !== "undefined" &&
    navigator.mediaDevices?.getUserMedia !== undefined;

  const clearBubbleTimers = useCallback((): void => {
    if (userTimerRef.current !== null) {
      window.clearTimeout(userTimerRef.current);
      userTimerRef.current = null;
    }
    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  }, []);

  const showUserBubble = useCallback((text: string): void => {
    if (userTimerRef.current !== null) window.clearTimeout(userTimerRef.current);
    setUserBubble(text);
    userTimerRef.current = window.setTimeout(() => setUserBubble(null), USER_BUBBLE_MS);
  }, []);

  const showReplyBubble = useCallback((message: ChatMessage): void => {
    if (replyTimerRef.current !== null) window.clearTimeout(replyTimerRef.current);
    setReplyBubble(message);
    replyTimerRef.current = window.setTimeout(
      () => setReplyBubble(null),
      replyDuration(message.content),
    );
  }, []);

  const toggleTts = (): void => {
    setTtsOn((value) => !value);
    if (ttsOn) stop();
  };

  const loadSessions = useCallback(async (): Promise<void> => {
    try {
      const data = await api.sessions();
      setSessions(data.sessions);
    } catch {
      // 会话列表不是关键路径
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (!active) {
      stop();
      cancelRecording();
    }
  }, [active, cancelRecording, stop]);

  useEffect(() => {
    if (!inputOpen && (recordingAudio || startingAudio)) cancelRecording();
  }, [cancelRecording, inputOpen, recordingAudio, startingAudio]);

  useEffect(() => {
    return () => {
      clearBubbleTimers();
      stop();
    };
  }, [clearBubbleTimers, stop]);

  useEffect(() => {
    if (!inputOpen) return;
    const element = inputRef.current;
    if (element === null) return;
    element.focus();
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 120)}px`;
  }, [inputOpen]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (viewport === null) return;
    const update = (): void => {
      setKeyboardOffset(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop));
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);

  const send = async (raw: string): Promise<void> => {
    const message = raw.trim();
    if (message === "" || sending) return;

    stop();
    clearBubbleTimers();
    setReplyBubble(null);
    setInput("");
    setInputOpen(false);
    setSending(true);
    showUserBubble(message);
    setMessages((prev) => [...prev, { role: "user", content: message }]);

    try {
      const data: ChatResponse = await api.chat(message, currentSessionId);
      const reply: ChatMessage = {
        role: "assistant",
        content: data.response,
        intentType: data.intent_type,
        graphPath: data.graph_path,
        citations: data.citations ?? [],
      };
      setCurrentSessionId(data.session_id);
      setMessages((prev) => [...prev, reply]);
      setUserBubble(null);
      await loadSessions();
      setSending(false);
      showReplyBubble(reply);
      if (ttsOn && data.response.trim() !== "") void speak(data.response);
      if (/花了|赚了|买了|预算|分配/.test(message)) onDataChanged();
    } catch (error) {
      const reply: ChatMessage = {
        role: "assistant",
        content: `抱歉，出了点问题：${error instanceof Error ? error.message : String(error)}`,
      };
      setMessages((prev) => [...prev, reply]);
      setUserBubble(null);
      setSending(false);
      showReplyBubble(reply);
    }
  };

  const switchSession = async (sessionId: string): Promise<void> => {
    if (sessionId === currentSessionId) return;
    stop();
    clearBubbleTimers();
    setUserBubble(null);
    setReplyBubble(null);
    setCurrentSessionId(sessionId);
    try {
      const detail: ChatSessionDetail = await api.sessionDetail(sessionId);
      setMessages(
        detail.messages.map((message) => ({
          role: message.role === "user" ? "user" : "assistant",
          content: message.content,
          intentType: message.intent_type,
          graphPath: message.graph_path,
          messageId: message.message_id,
          isProactive: message.is_proactive ?? false,
        })),
      );
    } catch {
      toast("加载历史失败", "error");
    }
    await loadSessions();
  };

  const openSession = async (sessionId: string): Promise<void> => {
    await switchSession(sessionId);
    setHistoryDetail(true);
  };

  const newSession = (): void => {
    stop();
    clearBubbleTimers();
    setUserBubble(null);
    setReplyBubble(null);
    setCurrentSessionId(null);
    setMessages([]);
    setInput("");
    setInputOpen(false);
    setHistoryOpen(false);
    setHistoryDetail(false);
    void loadSessions();
  };

  const deleteSession = async (sessionId: string): Promise<void> => {
    if (!window.confirm("删除这个对话？")) return;
    try {
      await api.deleteSession(sessionId);
      if (sessionId === currentSessionId) {
        stop();
        clearBubbleTimers();
        setUserBubble(null);
        setReplyBubble(null);
        setCurrentSessionId(null);
        setMessages([]);
        setHistoryDetail(false);
      }
      await loadSessions();
    } catch {
      toast("删除失败", "error");
    }
  };

  const sendFeedback = async (
    messageId: number | undefined,
    value: "helpful" | "inaccurate" | "mute",
  ): Promise<void> => {
    if (messageId === undefined) return;
    try {
      const result = await api.proactiveFeedback(messageId, value);
      setFeedbackDone((prev) => ({ ...prev, [messageId]: value }));
      toast(
        value === "mute"
          ? "好的，1 天内不再主动提醒"
          : value === "inaccurate"
            ? "收到，会调整判断"
            : "谢谢反馈",
        "success",
      );
      if (result.snooze_until !== null) setHistoryOpen(false);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send(input);
    }
  };

  const handleMicDown = (): void => {
    if (!canUseMic || sending || recordingAudio || startingAudio || asrState === "transcribing") {
      return;
    }
    stop();
    setAsrError("");
    clearRecorderError();
    setHoldOutside(false);
    setInputOpen(true);
    void startRecording();
  };

  const handleMicUp = async (): Promise<void> => {
    if (!recordingAudio && !startingAudio) {
      // start() 仍在等待权限时也要把 stopRequested 置位，避免权限返回后继续录音。
      await stopRecording();
      return;
    }
    if (holdOutside) {
      cancelRecording();
      setHoldOutside(false);
      setAsrError("已取消录音");
      return;
    }
    const audio = await stopRecording();
    if (audio !== null) await transcribe(audio);
  };

  const handleMicMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (!recordingAudio) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    setHoldOutside(outside);
  };

  const openHistory = (): void => {
    stop();
    clearBubbleTimers();
    setUserBubble(null);
    setReplyBubble(null);
    setHistoryOpen(true);
    setHistoryDetail(false);
    void loadSessions();
  };

  const closeHistory = (): void => {
    setHistoryOpen(false);
    setHistoryDetail(false);
  };

  const currentTitle =
    sessions.find((session) => session.session_id === currentSessionId)?.title ?? "当前会话";

  return (
    <div className={`page chat-immersive-page${layout === "mobile" ? " chat-mobile-layout" : ""}`}>
      <div className="chat-immersive">
        <div
          className={`chat-stage-shell${inputOpen ? " input-open" : ""}`}
          style={{ "--keyboard-offset": `${keyboardOffset}px` } as CSSProperties}
        >
          <Live2DStage model={model} status={avatarStatus} active={active} />

          <div className="chat-topbar">
            <button type="button" className="chat-pill" onClick={openHistory}>
              历史会话
            </button>
            <button type="button" className={`chat-pill${ttsOn ? " on" : ""}`} onClick={toggleTts}>
              {ttsOn ? "语音开" : "语音关"}
            </button>
          </div>

          {userBubble !== null && (
            <div className="chat-bubble chat-bubble-user" aria-live="polite">
              {userBubble}
            </div>
          )}

          {replyBubble !== null && (
            <div className="chat-bubble chat-bubble-reply" aria-live="polite">
              <div className="chat-bubble-head">
                <span>小账</span>
                <span className={`chat-bubble-status ${avatarStatus}`}>
                  {AVATAR_STATUS_LABEL[avatarStatus]}
                </span>
              </div>
              <div className="chat-bubble-scroll">
                <MessageBody
                  message={replyBubble}
                  feedbackDone={feedbackDone}
                  onFeedback={(messageId, value) => void sendFeedback(messageId, value)}
                />
              </div>
            </div>
          )}

          <div className="chat-input-dock">
            {inputOpen ? (
              <form
                className="chat-input-bubble"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send(input);
                }}
              >
                <textarea
                  ref={inputRef}
                  rows={1}
                  placeholder="说一句，例如「午饭 38」"
                  value={input}
                  onChange={(event) => {
                    setInput(event.target.value);
                    const element = event.currentTarget;
                    element.style.height = "auto";
                    element.style.height = `${Math.min(element.scrollHeight, 120)}px`;
                  }}
                  onKeyDown={handleKeyDown}
                />
                <div className="chat-input-actions">
                  {canUseMic && (
                    <button
                      type="button"
                      className={`chat-mic${recordingAudio ? " recording" : ""}${
                        holdOutside ? " outside" : ""
                      }`}
                      disabled={sending || asrState === "transcribing"}
                      aria-label="按住说话，松开转写"
                      title="按住说话，松开转写"
                      onPointerDown={(event) => {
                        event.preventDefault();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        handleMicDown();
                      }}
                      onPointerMove={handleMicMove}
                      onPointerUp={(event) => {
                        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                          event.currentTarget.releasePointerCapture(event.pointerId);
                        }
                        void handleMicUp();
                      }}
                      onPointerCancel={() => {
                        cancelRecording();
                        setHoldOutside(false);
                        setAsrError("已取消录音");
                      }}
                      onContextMenu={(event) => event.preventDefault()}
                      onKeyDown={(event) => {
                        if ((event.key === " " || event.key === "Enter") && !event.repeat) {
                          event.preventDefault();
                          handleMicDown();
                        }
                      }}
                      onKeyUp={(event) => {
                        if (event.key === " " || event.key === "Enter") {
                          event.preventDefault();
                          void handleMicUp();
                        }
                      }}
                    >
                      {startingAudio
                        ? "…"
                        : recordingAudio
                          ? `${holdOutside ? "松手取消" : "●"} ${formatDuration(recordingElapsed)}`
                          : asrState === "transcribing"
                            ? "转写中…"
                            : "🎙 按住说"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="chat-input-close"
                    onClick={() => setInputOpen(false)}
                  >
                    收起
                  </button>
                  <button
                    type="submit"
                    className="chat-input-send"
                    disabled={
                      sending || recordingAudio || startingAudio || asrState === "transcribing"
                    }
                  >
                    {sending ? "…" : "发送"}
                  </button>
                </div>
                {(asrError !== "" || recorderError !== "") && (
                  <p className="chat-asr-error" role="status">
                    {asrError || recorderError}
                  </p>
                )}
              </form>
            ) : (
              <button
                type="button"
                className="chat-input-capsule"
                onClick={() => setInputOpen(true)}
              >
                <span className="chat-input-dot" />
                说一句，例如「午饭 38」
              </button>
            )}
          </div>
        </div>

        {historyOpen && (
          <section className="chat-history" aria-label="历史会话">
            <header className="chat-history-head">
              <div>
                <span className="chat-history-kicker">HISTORY</span>
                <h2>{historyDetail ? currentTitle : "会话记录"}</h2>
              </div>
              <div className="chat-history-actions">
                <label className="history-model">
                  形象
                  <select
                    value={model}
                    onChange={(event) => {
                      const next = event.target.value === "whale" ? "whale" : "arch";
                      setModel(next);
                      window.localStorage.setItem("cb_avatar_model", next);
                    }}
                  >
                    <option value="arch">Arch-chan</option>
                    <option value="whale">鲸鱼娘（非商用）</option>
                  </select>
                </label>
                <button type="button" className="chat-pill" onClick={newSession}>
                  ＋ 新对话
                </button>
                <button type="button" className="chat-pill" onClick={closeHistory}>
                  关闭
                </button>
              </div>
            </header>

            {historyDetail ? (
              <div className="chat-history-detail">
                <button
                  type="button"
                  className="chat-history-back"
                  onClick={() => setHistoryDetail(false)}
                >
                  ← 返回会话列表
                </button>
                <div className="chat-history-messages">
                  {messages.length === 0 ? (
                    <p className="chat-history-empty">这个会话还没有消息。</p>
                  ) : (
                    messages.map((message, index) => (
                      <div className={`history-message ${message.role}`} key={index}>
                        <div className="history-message-role">
                          {message.role === "user" ? "我" : "小账"}
                        </div>
                        <MessageBody
                          message={message}
                          feedbackDone={feedbackDone}
                          onFeedback={(messageId, value) => void sendFeedback(messageId, value)}
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="chat-history-grid">
                {sessions.length === 0 && (
                  <div className="chat-history-empty">
                    还没有历史会话，先聊一句，记录会出现在这里。
                  </div>
                )}
                {sessions.map((session) => (
                  <article
                    className={`history-card${
                      session.session_id === currentSessionId ? " active" : ""
                    }`}
                    key={session.session_id}
                  >
                    <button
                      type="button"
                      className="history-card-main"
                      onClick={() => void openSession(session.session_id)}
                    >
                      <span className="history-card-date">
                        {dayLabel(session.updated_at)} · {timeLabel(session.updated_at)}
                      </span>
                      <b>{session.title || "未命名会话"}</b>
                      <span className="history-card-cta">打开详情 →</span>
                    </button>
                    <button
                      type="button"
                      className="history-card-delete"
                      aria-label={`删除会话 ${session.title || "未命名会话"}`}
                      onClick={() => void deleteSession(session.session_id)}
                    >
                      删除
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
