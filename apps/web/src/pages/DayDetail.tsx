import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../api/client.js";
import type { TransactionDto as Transaction } from "../api/types.js";
import { HexChart } from "../components/HexChart.js";
import { catEmoji, fmt } from "../utils/format.js";

export interface DayDetailProps {
  readonly dayKey: string; // YYYY-MM-DD
  readonly onBack: () => void;
}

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
  return CATEGORY_COLORS[category] ?? "#9ca3af";
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function timeOf(iso: string | null): string {
  if (iso === null) return "";
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 按日消费二级页：当日总额、分类六边形分布、逐笔流水 */
export function DayDetail({ dayKey, onBack }: DayDetailProps) {
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const from = dayKey;
      const next = new Date(`${dayKey}T00:00:00`);
      next.setDate(next.getDate() + 1);
      const to = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
      const res = await api.transactions({ from, to });
      setTransactions(
        res.transactions.filter(
          (txn) =>
            txn.transaction_time !== null &&
            txn.transaction_time.slice(0, 10) === dayKey,
        ),
      );
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [dayKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const dayExpense = useMemo(
    () =>
      transactions
        .filter((txn) => txn.type === "EXPENSE")
        .reduce((sum, txn) => sum + txn.amount, 0),
    [transactions],
  );
  const dayIncome = useMemo(
    () =>
      transactions
        .filter((txn) => txn.type === "INCOME")
        .reduce((sum, txn) => sum + txn.amount, 0),
    [transactions],
  );

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const txn of transactions) {
      if (txn.type !== "EXPENSE") continue;
      map.set(txn.category, (map.get(txn.category) ?? 0) + txn.amount);
    }
    return [...map.entries()]
      .map(([category, value]) => ({ label: category, value, color: categoryColor(category) }))
      .sort((a, b) => b.value - a.value);
  }, [transactions]);

  const [, month, day] = dayKey.split("-");

  return (
    <div className="dash-detail">
      <div className="dash-detail-head">
        <button type="button" className="dd-back" onClick={onBack}>
          ‹ 返回
        </button>
        <b className="dd-title">
          {Number(month)} 月 {Number(day)} 日
        </b>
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
      ) : (
        <>
          <div className="card dd-chart-card">
            <div className="dd-chart-total">
              <span>当日支出</span>
              <b className="num">¥{fmt(dayExpense)}</b>
            </div>
            <p className="dd-sub">
              {dayIncome > 0 ? `收入 +¥${fmt(dayIncome)} · ` : ""}共 {transactions.length} 笔
            </p>
          </div>

          {byCategory.length > 0 && (
            <>
              <div className="dd-section-title">分类分布</div>
              <HexChart data={byCategory} />
            </>
          )}

          <div className="dd-section-title">逐笔流水</div>
          {transactions.length === 0 ? (
            <div className="card-empty">
              <span>🍃</span>
              <p>这一天还没有记录。</p>
            </div>
          ) : (
            <div className="dd-daily">
              {transactions.map((txn) => {
                const isIncome = txn.type === "INCOME";
                return (
                  <div className="dd-daily-row" key={txn.transaction_id}>
                    <div className="dd-daily-ico">{catEmoji(txn.category)}</div>
                    <div className="dd-daily-main">
                      <span className="dd-daily-label">{txn.note ?? txn.category}</span>
                      <span className="dd-daily-count">
                        {timeOf(txn.transaction_time)} · {txn.category} · {isIncome ? "收入" : "支出"}
                      </span>
                    </div>
                    <b className={`dd-daily-amt${isIncome ? " income" : ""}`}>
                      {isIncome ? "+" : "-"}¥{fmt(txn.amount)}
                    </b>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
