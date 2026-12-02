import { useCallback, useEffect, useState } from "react";
import { parseCents } from "@cyberbudget/shared/money";

import { api } from "../api/client.js";
import type { DashboardData } from "../api/types.js";
import { catEmoji } from "../utils/format.js";
import { budgetProgress, dailyAverage, ledgerAmount as fmt, ledgerCents } from "../utils/ledger.js";

export interface DashboardPageProps {
  readonly active: boolean;
  readonly refreshKey: number;
}

/** 总览页：page-head + 12 栅格（总支出 / 记录规律 / 分类分布 / 近 7 日 / 最近交易 / 建议） */
export function DashboardPage({ active, refreshKey }: DashboardPageProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setData(await api.dashboard());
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
          <div className="empty-title">加载失败</div>
          <p className="empty-desc">{error}</p>
          <button className="btn-secondary" onClick={() => void load()}>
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

  return <DashboardReport data={data} />;
}

export function DashboardReport({ data }: { data: DashboardData }) {
  const now = new Date();
  const year = Number(data.year_month.slice(0, 4));
  const month = Number(data.year_month.slice(5, 7));
  const daysInMonth = new Date(year, month, 0).getDate();
  const daysPassed = Math.min(now.getUTCDate(), daysInMonth);
  const daysLeft = daysInMonth - daysPassed;
  const usage = budgetProgress(data.total_spent, data.total_budget);

  const rows = [...data.categories]
    .map((row) => ({ ...row, progress: budgetProgress(row.spent, row.budget) }))
    .sort((a, b) => b.percentage - a.percentage);
  const lead =
    rows.find((row) => row.progress.state === "over") ??
    rows.find((row) => row.progress.state === "full") ??
    rows.find((row) => row.progress.state === "near");
  const allocatedCount = rows.filter((row) => row.budget > 0).length;
  const calm = rows.find((row) => row.progress.state === "normal");

  const trend = data.activity.last_seven_days;
  const maxTrend = Math.max(...trend.map((day) => day.spent), 0);
  const trendSum = data.activity.seven_day_spent;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">
            OVERVIEW · {year}年{month}月
          </p>
          <h2 className="page-title">本月总览</h2>
          <p className="page-desc">收支、预算与记录规律放在一处，数字与账单逐笔对得上。</p>
        </div>
        <div className="head-side">
          <span className="chip" style={{ cursor: "default" }}>
            本月已过 {daysPassed} 天
          </span>
          <span className={`badge ${usage.state === "over" ? "red" : "lime"}`}>
            {usage.state === "unset" ? "未设月总预算" : `使用率 ${usage.label}`}
          </span>
        </div>
      </div>

      <div className="ov-grid">
        <section className="total-card">
          <div className="total-label">本月已支出 / SPENT</div>
          <div className="total-main">
            <span className="v num">¥{fmt(data.total_spent)}</span>
            <span className="u">CNY · {data.activity.expense_count} 笔</span>
          </div>
          <div className="total-foot">
            <div>
              <div className="tf-k">月总预算</div>
              <div className="tf-v num">¥{fmt(data.total_budget)}</div>
            </div>
            <div>
              <div className="tf-k">剩余可用</div>
              <div className="tf-v num lime">¥{fmt(data.remaining)}</div>
            </div>
            <div>
              <div className="tf-k">日均可用（剩 {daysLeft} 天）</div>
              <div className="tf-v num">
                {daysLeft > 0 && data.total_budget > 0
                  ? `¥${ledgerCents(dailyAverage(Math.max(data.remaining, 0), daysLeft))}`
                  : "—"}
              </div>
            </div>
          </div>
          <div className="total-bar">
            <div className="bar">
              <span style={{ width: `${usage.width}%` }} />
            </div>
            <div className="total-bar-meta">
              <span>{usage.state === "unset" ? "未设月总预算" : `已用 ${usage.label}`}</span>
              <span>已分配 {allocatedCount} 个分类</span>
            </div>
          </div>
        </section>

        <section className="card span-5">
          <div className="card-head">
            <div>
              <div className="card-title">记录规律</div>
              <div className="card-sub">基于当前流水实时计算</div>
            </div>
            <span className="badge ink tiny">基于流水</span>
          </div>
          <div className="pat-mini">
            <div>
              <span>有记录天数</span>
              <b className="num">{data.activity.recorded_days} 天</b>
            </div>
            <div>
              <span>分类数量</span>
              <b className="num">{rows.length} 个</b>
            </div>
            <div>
              <span>近 7 日有记录</span>
              <b className="num">{trend.filter((item) => item.recorded).length} 天</b>
            </div>
          </div>
        </section>

        <section className="card span-7">
          <div className="card-head">
            <div>
              <div className="card-title">分类支出分布</div>
              <div className="card-sub">按预算使用率降序 · {rows.length} 个分类</div>
            </div>
            <span className="badge ink">共 ¥{fmt(data.total_spent)}</span>
          </div>
          <div className="dist">
            {rows.length === 0 && <p className="card-sub">本月暂无分类支出或预算。</p>}
            {rows.map((row) => (
              <div className="dist-row" key={row.category}>
                <div className="icon-tile">{catEmoji(row.category)}</div>
                <span className="dist-name">{row.category}</span>
                <div
                  className={`bar${row.progress.state === "over" ? " red" : row.progress.state === "near" || row.progress.state === "full" ? " amber" : ""}`}
                >
                  <span style={{ width: `${row.progress.width}%` }} />
                </div>
                <span className="dist-pct">{row.progress.label}</span>
                <span className="dist-amt">¥{fmt(row.spent)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="card span-5">
          <div className="card-head">
            <div>
              <div className="card-title">近 7 日消费</div>
              <div className="card-sub">按日汇总 · 来自全部流水</div>
            </div>
            <span className="badge ink">峰值 ¥{fmt(maxTrend)}</span>
          </div>
          <div className="spark-bars">
            {trend.map((item, index) => (
              <div className="spark-col" key={item.date}>
                <div
                  className={`spark-bar${index === trend.length - 1 ? " last" : item.spent === maxTrend ? " peak" : ""}`}
                  style={{
                    height: `${maxTrend > 0 && item.spent > 0 ? Math.max((item.spent / maxTrend) * 88, 2) : 0}%`,
                  }}
                  title={`${item.date.slice(5).replace("-", "/")} ¥${fmt(item.spent)}`}
                />
                <span className="spark-x">{item.date.slice(5).replace("-", "/")}</span>
              </div>
            ))}
          </div>
          <div className="spark-foot">
            <span className="spark-sum num">
              ¥{fmt(trendSum)}
              <small>7 日合计</small>
            </span>
            <span>日均 ¥{ledgerCents(dailyAverage(trendSum, 7))}</span>
          </div>
        </section>

        <section className="card span-7">
          <div className="card-head">
            <div>
              <div className="card-title">最近交易</div>
              <div className="card-sub">与 AI 助手、账单页同一数据源</div>
            </div>
          </div>
          <div className="recent">
            {data.recent_transactions.length === 0 && (
              <p className="card-sub">记下第一笔后，就能在这里查看。</p>
            )}
            {data.recent_transactions.slice(0, 5).map((txn) => (
              <div className="recent-row" key={txn.transaction_id}>
                <div className="icon-tile">{catEmoji(txn.category)}</div>
                <div>
                  <div className="recent-name">{txn.note ?? txn.category}</div>
                  <div className="recent-meta">
                    {txn.transaction_time?.slice(5, 10).replace("-", "/")} · {txn.category}
                  </div>
                </div>
                <div className={`recent-amt${txn.type === "INCOME" ? " income" : ""}`}>
                  {txn.type === "INCOME" ? "+" : "-"}¥{fmt(txn.amount)}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="advice span-5">
          <div className="advice-head">
            <div className="advice-title">
              <i />
              规则触发 · 预算监控
            </div>
            {lead?.progress.state === "over" ? (
              <span className="badge red">超支</span>
            ) : lead !== undefined ? (
              <span className="badge amber">
                {lead.progress.state === "full" ? "已用完" : "接近上限"}
              </span>
            ) : (
              <span className="badge lime">{allocatedCount > 0 ? "正常" : "未设额度"}</span>
            )}
          </div>
          {lead !== undefined ? (
            <>
              <p className="advice-text">
                {lead.category}预算已使用 <b>{lead.progress.label}</b>
                {lead.progress.state === "over"
                  ? `，超出 ¥${ledgerCents(parseCents(lead.spent) - parseCents(lead.budget))}。`
                  : lead.progress.state === "full"
                    ? "，本月额度已用完。"
                    : `，本月还可用 ¥${ledgerCents(parseCents(lead.budget) - parseCents(lead.spent))}。`}
              </p>
              {calm !== undefined && (
                <p className="advice-sub">
                  另一条规则：{calm.category}已使用 {calm.progress.label}，本月还有 ¥
                  {ledgerCents(parseCents(calm.budget) - parseCents(calm.spent))} 可用，暂无需收紧。
                </p>
              )}
            </>
          ) : (
            <p className="advice-text">
              {allocatedCount > 0 ? "各分类已用额度均低于 80%。" : "设置分类额度后可查看预算提醒。"}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
