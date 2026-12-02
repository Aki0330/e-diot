import { useCallback, useEffect, useReducer, useRef, useState, type KeyboardEvent } from "react";

import { api } from "../api/client.js";
import type { ChatResponse, SessionItem } from "../api/types.js";
import { useToast } from "../components/Toast.js";
import { INTENT_LABELS, formatContent } from "../utils/format.js";

import { chatViewReducer, emptyChatView, submitsChat } from "./chat-state.js";

const SUGGESTIONS = [
  "午餐花了50元",
  "这个月餐饮花了多少",
  "餐饮2000，交通500，购物1000",
  "还剩多少预算",
  "帮我看看最近的账单",
];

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

interface SessionGroup {
  readonly label: string;
  readonly items: SessionItem[];
}

function groupSessions(sessions: readonly SessionItem[]): SessionGroup[] {
  const groups: SessionGroup[] = [];
  for (const session of sessions) {
    const label = dayLabel(session.updated_at);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.label === label) {
      last.items.push(session);
    } else {
      groups.push({ label, items: [session] });
    }
  }
  return groups;
}

interface SessionListProps {
  readonly sessions: readonly SessionItem[];
  readonly currentSessionId: string | null;
  readonly onSelect: (sessionId: string) => void;
  readonly onDelete: (sessionId: string) => void;
}

function SessionList({ sessions, currentSessionId, onSelect, onDelete }: SessionListProps) {
  const groups = groupSessions(sessions);
  return (
    <div className="session-groups">
      {groups.map((group) => (
        <div className="session-group" key={group.label}>
          <div className="session-group-title">{group.label}</div>
          {group.items.map((session) => (
            <div
              key={session.session_id}
              className={`rail-session${session.session_id === currentSessionId ? " active" : ""}`}
              onClick={() => onSelect(session.session_id)}
            >
              <span
                className="session-main"
                role="button"
                tabIndex={0}
                aria-current={session.session_id === currentSessionId ? "true" : undefined}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(session.session_id);
                  }
                }}
              >
                <span className="t">{session.title || "未命名会话"}</span>
                <span className="session-time">{timeLabel(session.updated_at)}</span>
              </span>
              <button
                className="del"
                aria-label={"删除对话「" + (session.title || "未命名会话") + "」"}
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(session.session_id);
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export interface ChatPageProps {
  readonly active: boolean;
  readonly sidebarCollapsed: boolean;
  /** 记账/预算类消息后让数据页失效 */
  readonly onDataChanged: () => void;
}

/** 对话页：会话列表 + 消息流 + 输入框（对应旧 initChatPage 及全部 chat 交互） */
export function ChatPage({ active, onDataChanged }: ChatPageProps) {
  const toast = useToast();
  const [sessions, setSessions] = useState<readonly SessionItem[]>([]);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [view, dispatch] = useReducer(chatViewReducer, emptyChatView(0, null));
  const [draft, setDraft] = useState("");
  const [feedbackDone, setFeedbackDone] = useState<Record<number, string>>({});
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const selected = useRef({ version: 0, id: null as string | null });
  const listRequest = useRef(0);
  const requests = useRef(new Map<string | number, Promise<ChatResponse>>());
  const drafts = useRef(new Map<string | number, string>());

  const loadSessions = useCallback(async (): Promise<void> => {
    const request = ++listRequest.current;
    try {
      const data = await api.sessions();
      if (request !== listRequest.current) return;
      setSessions(data.sessions);
    } catch {
      // 会话列表不是关键路径。
    }
  }, []);

  useEffect(() => {
    if (active) void loadSessions();
    else setSessionsOpen(false);
  }, [active, loadSessions]);

  useEffect(() => {
    if (active && messagesRef.current)
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [active, view.messages, view.status]);

  const switchSession = async (id: string | null): Promise<void> => {
    setSessionsOpen(false);
    const version = selected.current.version + 1;
    selected.current = { version, id };
    dispatch({ type: "select", version, id });
    setDraft(drafts.current.get(id ?? version) ?? "");
    if (id === null) {
      inputRef.current?.focus();
      return;
    }
    try {
      // 回到仍在发送的会话时，等待该笔请求落定，再读取完整的服务端记录。
      const pending = requests.current.get(id);
      if (pending) await Promise.allSettled([pending]);
      if (selected.current.version !== version) return;
      const detail = await api.sessionDetail(id);
      dispatch({
        type: "history",
        version,
        messages: detail.messages.map((message) => ({
          role: message.role === "user" ? "user" : "assistant",
          content: message.content,
          intentType: message.intent_type,
          graphPath: message.graph_path,
          messageId: message.message_id,
          isProactive: message.is_proactive ?? false,
        })),
      });
    } catch {
      dispatch({ type: "failure", version, error: "对话内容加载失败，请重新加载。" });
    }
  };

  const editDraft = (value: string): void => {
    const key = selected.current.id ?? selected.current.version;
    if (value) drafts.current.set(key, value);
    else drafts.current.delete(key);
    setDraft(value);
  };

  const send = async (): Promise<void> => {
    const content = draft.trim();
    const { version, id } = selected.current;
    const key = id ?? version;
    if (
      !content ||
      version !== view.version ||
      view.status !== "ready" ||
      requests.current.has(key)
    )
      return;
    const request = api.chat(content, id);
    requests.current.set(key, request);
    editDraft("");
    dispatch({ type: "send", version, content });
    try {
      const data = await request;
      if (selected.current.version === version) {
        selected.current = { version, id: data.session_id };
        if (id === null) {
          const nextDraft = drafts.current.get(key);
          if (nextDraft) drafts.current.set(data.session_id, nextDraft);
          drafts.current.delete(key);
        }
      }
      dispatch({
        type: "reply",
        version,
        id: data.session_id,
        message: {
          role: "assistant",
          content: data.response,
          intentType: data.intent_type,
          graphPath: data.graph_path,
        },
      });
      if (
        data.graph_path
          ?.split("→")
          .some((step) => step === "write_transaction" || step === "write_budget")
      )
        onDataChanged();
      void loadSessions();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "网络连接异常";
      dispatch({
        type: "failure",
        version,
        error: "未收到回复（" + detail + "）。如有记账，请先核对账单再重试。",
      });
      void loadSessions();
    } finally {
      requests.current.delete(key);
    }
  };

  const deleteSession = async (id: string): Promise<void> => {
    if (!window.confirm("删除这个对话和其中的消息？")) return;
    try {
      await api.deleteSession(id);
      drafts.current.delete(id);
      if (selected.current.id === id) void switchSession(null);
      void loadSessions();
    } catch {
      toast("对话删除失败，请重试", "error");
    }
  };

  const newSession = (): void => {
    void switchSession(null);
  };

  const fillSuggestion = (value: string): void => {
    editDraft(value);
    inputRef.current?.focus();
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
      if (result.snooze_until !== null) {
        setSessionsOpen(false);
      }
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (submitsChat(event.nativeEvent)) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">ASSISTANT · 对话记账</p>
          <h2 className="page-title">AI 助手</h2>
          <p className="page-desc">
            用日常语言记账、查预算、分配预算；每条回复都带可追溯的执行路径。
          </p>
        </div>
        <div className="head-side">
          <button className="btn-primary" onClick={newSession}>
            ＋ 新对话
          </button>
        </div>
      </div>

      <div className="chat-page">
        <section className="chat-panel">
          <div className="chat-panel-head">
            <span className="badge ink tiny">{view.id === null ? "新会话" : "会话中"}</span>
            <div className="chat-panel-actions">
              <button
                className="memory-btn chat-sessions-btn"
                onClick={() => setSessionsOpen(true)}
              >
                历史会话 {sessions.length}
              </button>
              <span className="badge lime tiny">自然语言</span>
            </div>
          </div>

          <div className="chat-messages" ref={messagesRef}>
            {view.messages.length === 0 && view.status === "ready" && !view.error && (
              <div className="chat-welcome">
                <div className="chat-welcome-emoji">👋</div>
                <div className="chat-welcome-title">你好，我是你的AI财务助手</div>
                <div className="chat-welcome-sub">可以记账、查预算、分配预算，随便聊聊～</div>
                <div className="chat-suggestions">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      className="chat-suggestion"
                      onClick={() => fillSuggestion(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {view.messages.map((message, index) => (
              <div key={index} className={`message ${message.role}`}>
                <div className="message-avatar">{message.role === "user" ? "😎" : "🤖"}</div>
                <div>
                  {message.isProactive === true && (
                    <div className="proactive-head">
                      <span className="badge amber tiny">主动消息</span>
                    </div>
                  )}
                  <div
                    className="message-bubble"
                    dangerouslySetInnerHTML={{ __html: formatContent(message.content) }}
                  />
                  {message.role === "assistant" && message.intentType && message.graphPath && (
                    <div className="msg-trace">
                      {INTENT_LABELS[message.intentType] ?? message.intentType} ·{" "}
                      {message.graphPath}
                    </div>
                  )}
                  {message.isProactive === true && message.messageId !== undefined && (
                    <div className="proactive-feedback">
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
                            onClick={() => void sendFeedback(message.messageId, "helpful")}
                          >
                            有帮助
                          </button>
                          <button
                            className="memory-btn"
                            onClick={() => void sendFeedback(message.messageId, "inaccurate")}
                          >
                            不准确
                          </button>
                          <button
                            className="memory-btn"
                            onClick={() => void sendFeedback(message.messageId, "mute")}
                          >
                            暂时别提醒
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {view.error && (
              <p className="profile-hint" role="alert">
                {view.error}{" "}
                {view.id && (
                  <button className="memory-btn" onClick={() => void switchSession(view.id)}>
                    重新加载
                  </button>
                )}
              </p>
            )}
            {view.status !== "ready" && (
              <div
                className="typing-dots"
                role="status"
                aria-label={view.status === "loading" ? "正在加载对话" : "正在等待回复"}
              >
                <span />
                <span />
                <span />
              </div>
            )}
          </div>

          <div className="chat-input-area">
            <div className="chat-input-wrap">
              <textarea
                id="chat-input"
                ref={inputRef}
                aria-label="输入消息"
                rows={1}
                placeholder="输入消息..."
                value={draft}
                onChange={(event) => {
                  editDraft(event.target.value);
                  const element = event.currentTarget;
                  element.style.height = "auto";
                  element.style.height = `${Math.min(element.scrollHeight, 100)}px`;
                }}
                onKeyDown={handleKeyDown}
              />
            </div>
            <button
              className="btn-send"
              aria-label="发送消息"
              disabled={view.status !== "ready"}
              onClick={() => void send()}
            >
              ➤
            </button>
          </div>
        </section>

        <aside className="chat-rail">
          <div className="rail-card">
            <div className="rail-title">会话 / SESSIONS</div>
            <div className="rail-sessions">
              <SessionList
                sessions={sessions}
                currentSessionId={view.id}
                onSelect={(sessionId) => void switchSession(sessionId)}
                onDelete={(sessionId) => void deleteSession(sessionId)}
              />
            </div>
          </div>

          <div className="rail-card">
            <div className="rail-title">快速输入 / PROMPTS</div>
            <div className="chat-suggestions">
              {SUGGESTIONS.slice(0, 3).map((suggestion) => (
                <button
                  key={suggestion}
                  className="chat-suggestion"
                  onClick={() => fillSuggestion(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>

          <div className="rail-card">
            <div className="rail-title">状态 / STATUS</div>
            <div className="rail-status">
              <div className="row">
                <span>连接</span>
                <b>ONLINE</b>
              </div>
              <div className="row">
                <span>会话数</span>
                <b>{sessions.length}</b>
              </div>
              <div className="row">
                <span>数据</span>
                <b>实时</b>
              </div>
            </div>
          </div>
        </aside>

        {sessionsOpen && (
          <div className="session-drawer-mask" onClick={() => setSessionsOpen(false)}>
            <div className="session-drawer" onClick={(event) => event.stopPropagation()}>
              <div className="drawer-head">
                <b>历史会话</b>
                <button className="memory-btn" onClick={() => setSessionsOpen(false)}>
                  关闭
                </button>
              </div>
              <button
                className="btn-primary"
                onClick={() => {
                  newSession();
                  setSessionsOpen(false);
                }}
              >
                ＋ 新对话
              </button>
              <div className="rail-sessions">
                <SessionList
                  sessions={sessions}
                  currentSessionId={view.id}
                  onSelect={(sessionId) => {
                    void switchSession(sessionId);
                    setSessionsOpen(false);
                  }}
                  onDelete={(sessionId) => void deleteSession(sessionId)}
                />
                {sessions.length === 0 && <p className="profile-hint">还没有历史会话。</p>}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
