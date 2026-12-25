import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";

import { api } from "../api/client.js";
import type {
  DashboardCategory,
  DashboardData,
  TransactionDto as Transaction,
} from "../api/types.js";
import { DonutChart } from "../components/DonutChart.js";
import { HexChart } from "../components/HexChart.js";
import { catEmoji, fmt } from "../utils/format.js";
import {
  computeInsights,
  computeWeeklyReview,
  currentMonday,
  loadFeedback,
  saveFeedback,
  type InsightFeedback,
} from "../utils/insights.js";

/** 分类色板（六边形图用，与 emoji 语义对应的稳定色） */
const CATEGORY_COLORS: Record<string, string> = {
  餐饮: "#f59e0b",
  交通: "#3b82f6",
  购物: "#ec4899",
  娱乐: "#8b5cf6",
  住房: "#10b981",
  医疗: "#ef4444",
  教育: "#06b6d4",
  工资: "#84cc16",
  分红: "#f43f5e",
  其他: "#9ca3af",
};

function categoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? CATEGORY_COLORS.其他 ?? "#9ca3af";
}

/** 洞察结构化卡片：每类洞察的图标和短标签 */
const INSIGHT_META: Record<string, { icon: string; tag: string }> = {
  trend: { icon: "📈", tag: "走势变化" },
  category: { icon: "🍰", tag: "花销去向" },
  timing: { icon: "🕒", tag: "消费时段" },
  frequency: { icon: "🗓️", tag: "记账节奏" },
};

export type DashboardDetailKind = "trend" | "category" | "insights" | "weekly";

export interface DashboardDetailProps {
  readonly kind: DashboardDetailKind;
  readonly onBack: () => void;
}

export type { InsightFeedback };

export function onFeedback(kind: string, value: InsightFeedback): void {
  const map = loadFeedback();
  map[kind] = value;
  saveFeedback(map);
}

/** 二级详情页标题 */
export function detailTitle(kind: DashboardDetailKind): string {
  switch (kind) {
    case "trend":
      return "近 7 日消费";
    case "category":
      return "钱花在哪了";
    case "insights":
      return "生活洞察";
    case "weekly":
      return "周度回顾";
  }
}

/** 一级入口卡片需要的关键数字摘要 */
export function detailSummary(
  kind: DashboardDetailKind,
  transactions: readonly Transaction[],
  categories: readonly DashboardCategory[],
): { primary: string; secondary: string } {
  switch (kind) {
    case "trend": {
      const week7 = lastDays(transactions, 7);
      const total = sum(week7);
      const avg = week7.length > 0 ? total / 7 : 0;
      return { primary: `¥${fmt(total)}`, secondary: `日均 ¥${fmt(avg)}` };
    }
    case "category": {
      // 与二级页 CategoryDetail 同源：都用 dashboard 返回的当月 categories
      const total = categories.reduce((sum0, row) => sum0 + row.spent, 0);
      const top = [...categories].sort((a, b) => b.spent - a.spent)[0];
      if (top === undefined || total <= 0) {
        return { primary: `${categories.length} 类`, secondary: "暂无记录" };
      }
      return {
        primary: `${categories.length} 类`,
        secondary: `${top.category}占 ${Math.round((top.spent / total) * 100)}%`,
      };
    }
    case "insights": {
      // 与二级页 InsightsDetail 同源：用户点了「不再显示」的洞察不计入
      const feedback = loadFeedback();
      const n = computeInsights(transactions).filter(
        (insight) => feedback[insight.kind] !== "hidden",
      ).length;
      return { primary: `${n} 条新发现`, secondary: n > 0 ? "从账单里看出规律" : "记几笔后会更多" };
    }
    case "weekly": {
      const weekly = computeWeeklyReview(transactions, currentMonday());
      return { primary: weekly.label, secondary: `支出 ¥${fmt(weekly.expense)}` };
    }
  }
}

export function DashboardDetail({ kind, onBack }: DashboardDetailProps) {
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
    void load();
  }, [load]);

  return (
    <div className="dash-detail">
      <div className="dash-detail-head">
        <button type="button" className="dd-back" onClick={onBack}>
          ‹ 返回
        </button>
        <b className="dd-title">{detailTitle(kind)}</b>
      </div>

      {error !== null ? (
        <div className="empty">
          <div className="empty-icon">😵</div>
          <div className="empty-title">数据没加载出来</div>
          <p className="empty-desc">{error}</p>
          <button className="btn-secondary" type="button" onClick={() => void load()}>
            重新加载
          </button>
        </div>
      ) : data === null ? (
        <div className="dd-loading">
          <div className="spinner" />
        </div>
      ) : (
        <>
          {kind === "trend" && <TrendDetail transactions={transactions} />}
          {kind === "category" && (
            <CategoryDetail categories={data.categories} budget={data.total_budget} />
          )}
          {kind === "insights" && <InsightsDetail transactions={transactions} />}
          {kind === "weekly" && <WeeklyDetail transactions={transactions} />}
        </>
      )}
    </div>
  );
}

function lastDays(txns: readonly Transaction[], days: number): Transaction[] {
  // 与 TrendDetail 的 7 天窗口完全一致：今天往前 days-1 天，共 days 个自然日
  const now = new Date();
  const keys = new Set<string>();
  for (let i = 0; i < days; i++) {
    keys.add(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
  }
  return txns.filter(
    (txn) => txn.type === "EXPENSE" && keys.has(dayKey(new Date(txn.transaction_time))),
  );
}

function sum(txns: readonly Transaction[]): number {
  return txns.reduce((total, txn) => total + txn.amount, 0);
}

function TrendDetail({ transactions }: { transactions: readonly Transaction[] }) {
  const now = new Date();
  const trend = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - index));
    const key = dayKey(date);
    const value = transactions
      .filter((txn) => txn.type === "EXPENSE" && dayKey(new Date(txn.transaction_time)) === key)
      .reduce((sum0, txn) => sum0 + txn.amount, 0);
    return { key, label: `${date.getMonth() + 1}/${date.getDate()}`, value };
  });
  const maxTrend = Math.max(...trend.map((item) => item.value), 1);
  const trendSum = trend.reduce((sum0, item) => sum0 + item.value, 0);

  const daily = [...trend].reverse();
  const total = daily.filter((t) => t.value > 0).reduce((sum0, t) => sum0 + t.value, 0);
  const count = daily.filter((t) => t.value > 0).length;

  return (
    <>
      <div className="card dd-chart-card">
        <div className="dd-chart-total">
          <span>7 日合计</span>
          <b className="num">¥{fmt(trendSum)}</b>
        </div>
        <div className="week-chart">
          {trend.map((item, index) => (
            <div className="week-col" key={item.key}>
              <span className={`week-val num${item.value > 0 ? "" : " zero"}`}>
                {item.value > 0 ? fmt(item.value) : "—"}
              </span>
              <div
                className={`week-bar${index === trend.length - 1 ? " today" : item.value === maxTrend && item.value > 0 ? " peak" : ""}`}
                style={{ height: `${Math.max((item.value / maxTrend) * 100, 3)}%` }}
                title={`${item.label} ¥${fmt(item.value)}`}
              />
              <span className={`week-x${index === trend.length - 1 ? " today" : ""}`}>
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="dd-section-title">每日明细</div>
      {count === 0 ? (
        <div className="card-empty">
          <span>🍃</span>
          <p>近 7 天还没有支出记录。</p>
        </div>
      ) : (
        <div className="dd-daily">
          {daily
            .filter((item) => item.value > 0)
            .map((item) => (
              <div className="dd-daily-row" key={item.key}>
                <span className="dd-daily-ico">{catEmoji("全部")}</span>
                <div className="dd-daily-main">
                  <span className="dd-daily-label">{item.label}</span>
                  <span className="dd-daily-count">
                    {
                      transactions.filter(
                        (txn) =>
                          txn.type === "EXPENSE" &&
                          dayKey(new Date(txn.transaction_time)) === item.key,
                      ).length
                    }{" "}
                    笔支出
                  </span>
                </div>
                {item.value === Math.max(...trend.map((t) => t.value)) && item.value > 0 && (
                  <span className="badge amber tiny">峰值</span>
                )}
                <b className="dd-daily-amt num">¥{fmt(item.value)}</b>
              </div>
            ))}
        </div>
      )}
      <p className="dd-foot-note">
        合计 ¥{fmt(total)} · 共 {count} 天有记录
      </p>
    </>
  );
}

function CategoryDetail({
  categories,
  budget,
}: {
  categories: readonly { category: string; spent: number; budget: number; percentage: number }[];
  budget: number;
}) {
  const rows = [...categories].sort((a, b) => b.percentage - a.percentage);
  const totalSpent = rows.reduce((sum0, row) => sum0 + row.spent, 0);
  const [view, setView] = useState<"donut" | "hex" | "list">("donut");

  const hexData = rows.map((row) => ({
    label: row.category,
    value: row.spent,
    color: categoryColor(row.category),
  }));

  return (
    <>
      <div className="card dd-chart-card">
        <div className="dd-chart-total">
          <span>分类支出合计</span>
          <b className="num">¥{fmt(totalSpent)}</b>
        </div>
        <p className="dd-sub">
          月预算 ¥{fmt(budget)} · 共 {rows.length} 个分类
        </p>
      </div>

      <div className="dd-section-title dd-section-head">
        <span>分类分布</span>
        <div className="dd-seg">
          <button
            type="button"
            className={`dd-seg-btn${view === "donut" ? " on" : ""}`}
            onClick={() => setView("donut")}
          >
            环形
          </button>
          <button
            type="button"
            className={`dd-seg-btn${view === "hex" ? " on" : ""}`}
            onClick={() => setView("hex")}
          >
            六边形
          </button>
          <button
            type="button"
            className={`dd-seg-btn${view === "list" ? " on" : ""}`}
            onClick={() => setView("list")}
          >
            列表
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="card-empty">
          <span>🍃</span>
          <p>这个月还没有分类支出，记两笔就能看到分布。</p>
        </div>
      ) : view === "donut" ? (
        <DonutChart data={hexData} />
      ) : view === "hex" ? (
        <HexChart data={hexData} />
      ) : (
        <div className="dist">
          {rows.map((row) => (
            <div className="dist-row" key={row.category}>
              <div className="icon-tile">{catEmoji(row.category)}</div>
              <div className="dist-name-wrap">
                <span className="dist-name">{row.category}</span>
                <span
                  className={`dist-state ${row.percentage >= 100 ? "over" : row.percentage >= 80 ? "near" : "normal"}`}
                >
                  {row.percentage >= 100
                    ? `超 ¥${fmt(Math.max(row.spent - row.budget, 0))}`
                    : `剩 ¥${fmt(Math.max(row.budget - row.spent, 0))}`}
                </span>
              </div>
              <div
                className={`bar${row.percentage >= 100 ? " red" : row.percentage >= 80 ? " amber" : ""}`}
              >
                <span style={{ width: `${Math.min(row.percentage, 100)}%` }} />
              </div>
              <span className="dist-pct">{Math.round(row.percentage)}%</span>
              <span className="dist-amt">¥{fmt(row.spent)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function InsightsDetail({ transactions }: { transactions: readonly Transaction[] }) {
  const insights = computeInsights(transactions);
  const [feedback, setFeedback] = useStateFeedback();
  const visible = insights.filter((insight) => feedback[insight.kind] !== "hidden");

  return (
    <>
      <div className="dd-section-title">{visible.length} 条洞察</div>
      {visible.length === 0 ? (
        <div className="card-empty">
          <span>🔍</span>
          <p>再记几笔，就能看出你的消费规律了。</p>
        </div>
      ) : (
        <div className="insight-list">
          {visible.map((insight) => {
            const rating = feedback[insight.kind];
            const meta = INSIGHT_META[insight.kind] ?? { icon: "💡", tag: "洞察" };
            return (
              <div
                className={`insight-item${rating === "helpful" ? " rated" : ""}`}
                key={insight.kind}
              >
                <div className="insight-head">
                  <span className="insight-ico" aria-hidden="true">
                    {meta.icon}
                  </span>
                  <div className="insight-head-main">
                    <span className="insight-tag">{meta.tag}</span>
                    <b className="insight-title">{insight.title}</b>
                  </div>
                  {rating === "helpful" && <span className="badge lime tiny">有帮助</span>}
                </div>
                <p className="insight-detail">{insight.detail}</p>
                {insight.basis.length > 0 && (
                  <div className="insight-basis">
                    {insight.basis.map((txn) => (
                      <span key={txn.transaction_id} className="ib-chip">
                        {catEmoji(txn.category)} {txn.category} ¥{fmt(txn.amount)}
                      </span>
                    ))}
                  </div>
                )}
                <div className="insight-actions">
                  <button
                    type="button"
                    className="ia-btn"
                    onClick={() => rate(insight.kind, "helpful", setFeedback)}
                  >
                    有帮助
                  </button>
                  <button
                    type="button"
                    className="ia-btn"
                    onClick={() => rate(insight.kind, "inaccurate", setFeedback)}
                  >
                    不准确
                  </button>
                  <button
                    type="button"
                    className="ia-btn"
                    onClick={() => rate(insight.kind, "hidden", setFeedback)}
                  >
                    不再显示
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function useStateFeedback(): [
  Record<string, InsightFeedback>,
  Dispatch<SetStateAction<Record<string, InsightFeedback>>>,
] {
  const [feedback, setFeedback] = useState<Record<string, InsightFeedback>>(() => loadFeedback());
  return [feedback, setFeedback];
}

function rate(
  kind: string,
  value: InsightFeedback,
  setFeedback: (
    fn: (prev: Record<string, InsightFeedback>) => Record<string, InsightFeedback>,
  ) => void,
): void {
  setFeedback((prev) => {
    const next = { ...prev, [kind]: value };
    saveFeedback(next);
    return next;
  });
}

function WeeklyDetail({ transactions }: { transactions: readonly Transaction[] }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const monday = currentMonday();
  monday.setDate(monday.getDate() + weekOffset * 7);
  const weekly = computeWeeklyReview(transactions, monday);

  return (
    <>
      <div className="dd-week-nav">
        <button type="button" className="wn-btn" onClick={() => setWeekOffset((o) => o - 1)}>
          ← 上一周
        </button>
        {weekOffset < 0 && (
          <button type="button" className="wn-btn" onClick={() => setWeekOffset((o) => o + 1)}>
            下一周 →
          </button>
        )}
        <span className="dd-week-label">{weekly.label}</span>
      </div>

      {weekly.count === 0 ? (
        <div className="card-empty">
          <span>📅</span>
          <p>这一周还没有记录。</p>
        </div>
      ) : (
        <>
          <div className="weekly-stats">
            <div className="ws-item">
              <span>支出</span>
              <b className="num">¥{fmt(weekly.expense)}</b>
            </div>
            <div className="ws-item">
              <span>收入</span>
              <b className="num">+¥{fmt(weekly.income)}</b>
            </div>
            <div className="ws-item">
              <span>笔数</span>
              <b className="num">{weekly.count}</b>
            </div>
          </div>
          {weekly.top.length > 0 && (
            <>
              <div className="dd-section-title">支出最多</div>
              <div className="weekly-top">
                {weekly.top.map((item) => (
                  <span key={item.category} className="wt-chip">
                    {catEmoji(item.category)} {item.category} ¥{fmt(item.amount)}
                  </span>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
