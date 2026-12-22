import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client.js";
import type { DashboardData, TransactionDto as Transaction, UserProfile } from "../api/types.js";
import type { Tab } from "../tabs.js";
import { fmt } from "../utils/format.js";
import { detailSummary, type DashboardDetailKind } from "./DashboardDetail.js";

export interface DashboardPageProps {
  readonly active: boolean;
  readonly refreshKey: number;
  readonly user?: UserProfile | null;
  readonly onNavigate?: (tab: Tab) => void;
  readonly onNavigateDetail?: (kind: DashboardDetailKind) => void;
}

const MONTHS = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

const ENTRY_ITEMS: readonly {
  kind: DashboardDetailKind;
  title: string;
  icon: string;
}[] = [
  { kind: "trend", title: "近 7 日消费", icon: "📈" },
  { kind: "category", title: "钱花在哪了", icon: "🍰" },
  { kind: "insights", title: "生活洞察", icon: "💡" },
  { kind: "weekly", title: "周度回顾", icon: "🗓️" },
];

/** 一览页（一级）：本月结果核心卡 + 四个入口卡片，详情进二级页 */
export function DashboardPage({
  active,
  refreshKey,
  user,
  onNavigate,
  onNavigateDetail,
}: DashboardPageProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [dashboard, txns] = await Promise.all([api.dashboard(), api.transactions()]);
      setData(dashboard);
      setTransactions(txns.transactions);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, refreshKey, load]);

  if (error !== null && data === null) {
    return (
      <div className="page">
        <div className="empty">
          <div className="empty-icon">😵</div>
          <div className="empty-title">数据没加载出来</div>
          <p className="empty-desc">{error}</p>
          <button className="btn-secondary" type="button" onClick={() => void load()}>
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (data === null) {
    return (
      <div className="page">
        <div className="empty">
          <div className="spinner" />
        </div>
      </div>
    );
  }

  const now = new Date();
  const year = Number(data.year_month.slice(0, 4));
  const month = Number(data.year_month.slice(5, 7));
  const daysInMonth = new Date(year, month, 0).getDate();
  const daysPassed = Math.min(now.getDate(), daysInMonth);
  const daysLeft = Math.max(daysInMonth - daysPassed, 1);
  const usage =
    data.total_budget > 0 ? Math.round((data.total_spent / data.total_budget) * 100) : 0;

  const monthKey = data.year_month.slice(0, 7);
  const monthTxns = transactions.filter(
    (txn) =>
      txn.transaction_time !== null && dayKey(new Date(txn.transaction_time)).startsWith(monthKey),
  );
  const expenseTxns = monthTxns.filter((txn) => txn.type === "EXPENSE");

  const avgPerDay = daysPassed > 0 ? data.total_spent / daysPassed : 0;
  const projectedSave = data.remaining - avgPerDay * daysLeft;

  const rows = [...data.categories].sort((a, b) => b.percentage - a.percentage);

  const outcome =
    data.total_budget <= 0
      ? "先设一个月度预算，我们才能帮你盯着花。"
      : usage >= 100
        ? `已超出预算 ¥${fmt(data.total_spent - data.total_budget)}，先把最花的两类收一收。`
        : projectedSave > 0
          ? `按现在的节奏，月底预计还能剩下 ¥${fmt(projectedSave)}。`
          : `按现在的节奏，月底可能超出 ¥${fmt(Math.abs(projectedSave))}；每天控制在 ¥${fmt(data.remaining / daysLeft)} 以内就稳了。`;

  return (
    <div className="page dash-page">
      <div className="page-head">
        <div>
          <p className="eyebrow">
            {MONTHS[month - 1] ?? ""} {year} · OVERVIEW
          </p>
          <h2 className="page-title">
            {greeting()}
            {user !== null && user !== undefined ? `，${user.username}` : ""}
          </h2>
          <p className="page-desc">
            {month} 月已经过去 {daysPassed} 天，你记下了 {expenseTxns.length} 笔支出。
          </p>
        </div>
        <div className="head-side">
          <span className="pill-soft">本月还剩 {daysLeft} 天</span>
          {onNavigate !== undefined && (
            <button className="btn-primary btn-sm" onClick={() => onNavigate("transactions")}>
              ＋ 记一笔
            </button>
          )}
        </div>
      </div>

      {expenseTxns.length === 0 && (
        <section className="onboard">
          <span className="onboard-emoji">🌱</span>
          <div className="onboard-main">
            <b>这个月还没有记录，从一句话开始就行</b>
            <p>说一句「今天午饭 28」，30 秒记完第一笔，之后所有统计都会自动长出来。</p>
          </div>
          {onNavigate !== undefined && (
            <button className="btn-primary btn-sm" onClick={() => onNavigate("chat")}>
              去说一句
            </button>
          )}
        </section>
      )}

      <section className="hero-card">
        <div className="hero-main">
          <div className="hero-label">本月已支出 / SPENT</div>
          <div className="hero-amount num">
            <span>¥</span>
            {fmt(data.total_spent)}
          </div>
          <p className={`hero-outcome${usage >= 100 ? " warn" : ""}`}>{outcome}</p>
          <div className="hero-bar">
            <span style={{ width: `${Math.min(usage, 100)}%` }} />
          </div>
          <div className="hero-bar-meta">
            <span>月预算 ¥{fmt(data.total_budget)}</span>
            <span>已用 {usage}%</span>
          </div>
        </div>

        <div className="hero-side">
          <div className="hero-tile">
            <span className="ht-k">剩余可用</span>
            <b className="ht-v num lime">¥{fmt(data.remaining)}</b>
            <span className="ht-s">还剩 {daysLeft} 天</span>
          </div>
          <div className="hero-tile">
            <span className="ht-k">日均可用</span>
            <b className="ht-v num">¥{fmt(usage >= 100 ? 0 : data.remaining / daysLeft)}</b>
            <span className="ht-s">按剩余天数摊</span>
          </div>
          <div className="hero-tile">
            <span className="ht-k">分类数</span>
            <b className="ht-v num">{rows.length}</b>
            <span className="ht-s">已分配预算</span>
          </div>
        </div>
      </section>

      <div className="dash-entries">
        {ENTRY_ITEMS.map((item) => {
          const summary = detailSummary(item.kind, transactions, data.categories);
          return (
            <button
              type="button"
              className="dash-entry"
              key={item.kind}
              onClick={() => onNavigateDetail?.(item.kind)}
            >
              <span className="de-icon">{item.icon}</span>
              <div className="de-body">
                <span className="de-title">{item.title}</span>
                <span className="de-sub">{summary.secondary}</span>
              </div>
              <div className="de-end">
                <span className="de-primary">{summary.primary}</span>
                <span className="de-arrow">▸</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
