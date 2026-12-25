import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../api/client.js";
import type { TransactionDto as Transaction } from "../api/types.js";
import { DonutChart } from "../components/DonutChart.js";
import { Modal } from "../components/Modal.js";
import { useToast } from "../components/Toast.js";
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

function dateTimeOf(iso: string | null): string {
  if (iso === null) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toLocalInput(iso: string | null): string {
  const d = iso === null ? new Date() : new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface TxForm {
  readonly type: "EXPENSE" | "INCOME";
  readonly amount: string;
  readonly category: string;
  readonly note: string;
  readonly time: string;
}

/** 按日消费二级页：当日总额、分类分布、逐笔明细（可展开、可编辑删除） */
export function DayDetail({ dayKey, onBack }: DayDetailProps) {
  const toast = useToast();
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [form, setForm] = useState<TxForm>({
    type: "EXPENSE",
    amount: "",
    category: "",
    note: "",
    time: toLocalInput(null),
  });

  const load = useCallback(async (): Promise<void> => {
    try {
      const from = dayKey;
      const next = new Date(`${dayKey}T00:00:00`);
      next.setDate(next.getDate() + 1);
      const to = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
      const res = await api.transactions({ from, to });
      setTransactions(
        res.transactions.filter(
          (txn) => txn.transaction_time !== null && txn.transaction_time.slice(0, 10) === dayKey,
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

  useEffect(() => {
    setExpanded(null);
  }, [dayKey]);

  const dayExpense = useMemo(
    () =>
      transactions
        .filter((txn) => txn.type === "EXPENSE")
        .reduce((sum, txn) => sum + txn.amount, 0),
    [transactions],
  );
  const dayIncome = useMemo(
    () =>
      transactions.filter((txn) => txn.type === "INCOME").reduce((sum, txn) => sum + txn.amount, 0),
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

  const categories = useMemo(
    () => [...new Set(transactions.map((txn) => txn.category))],
    [transactions],
  );

  const openEdit = (txn: Transaction): void => {
    setEditing(txn);
    setForm({
      type: txn.type === "INCOME" ? "INCOME" : "EXPENSE",
      amount: String(txn.amount),
      category: txn.category,
      note: txn.note ?? "",
      time: toLocalInput(txn.transaction_time),
    });
  };

  const saveForm = async (): Promise<void> => {
    if (editing === null) return;
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("请输入有效金额");
    const categoryName = form.category.trim();
    if (categoryName === "") throw new Error("请填写分类");
    await api.updateTransaction(editing.transaction_id, {
      amount,
      type: form.type,
      category: categoryName,
      note: form.note.trim() === "" ? null : form.note.trim(),
      transaction_time: new Date(form.time).toISOString(),
    });
    toast("已经改好了", "success");
    setEditing(null);
    await load();
  };

  const remove = async (txn: Transaction): Promise<void> => {
    if (!window.confirm(`删除这笔「${txn.note ?? txn.category}」？`)) return;
    try {
      await api.deleteTransaction(txn.transaction_id);
      setExpanded(null);
      await load();
      toast("这笔已删除", "success");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : String(cause), "error");
    }
  };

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
              <DonutChart data={byCategory} />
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
                const open = expanded === txn.transaction_id;
                return (
                  <div className={`trow${open ? " open" : ""}`} key={txn.transaction_id}>
                    <button
                      type="button"
                      className="trow-btn"
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? null : txn.transaction_id)}
                    >
                      <div className="icon-tile">{catEmoji(txn.category)}</div>
                      <div className="trow-main">
                        <div className="trow-name">
                          {txn.note ?? txn.category}
                          <span className="badge ink tiny">{txn.category}</span>
                        </div>
                        <div className="trow-meta">
                          {timeOf(txn.transaction_time)} · {isIncome ? "收入" : "支出"}
                        </div>
                      </div>
                      <div className={`trow-amt${isIncome ? " income" : ""}`}>
                        <span className="sign">{isIncome ? "+" : "-"}</span>¥{fmt(txn.amount)}
                        <span className="trow-chev">{open ? "▴" : "▾"}</span>
                      </div>
                    </button>

                    {open && (
                      <div className="trow-detail">
                        <div className="detail-quote">
                          <span className="q-k">原始备注</span>“{txn.note ?? "（没有备注）"}”
                        </div>
                        <div className="detail-grid">
                          <div className="detail-cell">
                            <div className="k">分类</div>
                            <div className="v">
                              {catEmoji(txn.category)} {txn.category}
                            </div>
                          </div>
                          <div className="detail-cell">
                            <div className="k">金额</div>
                            <div className="v">
                              {isIncome ? "+" : "-"}¥{fmt(txn.amount)}
                            </div>
                          </div>
                          <div className="detail-cell">
                            <div className="k">时间</div>
                            <div className="v">{dateTimeOf(txn.transaction_time)}</div>
                          </div>
                          <div className="detail-cell">
                            <div className="k">录入方式</div>
                            <div className="v">手动 / 对话</div>
                          </div>
                        </div>
                        <div className="tx-actions">
                          <button className="memory-btn" onClick={() => openEdit(txn)}>
                            编辑
                          </button>
                          <button className="memory-btn danger" onClick={() => void remove(txn)}>
                            删除
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {editing !== null && (
        <Modal
          title="改这一笔"
          onClose={() => setEditing(null)}
          onConfirm={saveForm}
          confirmLabel="保存修改"
        >
          <div className="form-group">
            <label>类型</label>
            <select
              value={form.type}
              onChange={(event) =>
                setForm({ ...form, type: event.target.value as "EXPENSE" | "INCOME" })
              }
            >
              <option value="EXPENSE">支出</option>
              <option value="INCOME">收入</option>
            </select>
          </div>
          <div className="form-group">
            <label>金额</label>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="如 35.50"
              value={form.amount}
              onChange={(event) => setForm({ ...form, amount: event.target.value })}
            />
          </div>
          <div className="form-group">
            <label>分类</label>
            <input
              list="day-tx-categories"
              placeholder="如 餐饮"
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
            />
            <datalist id="day-tx-categories">
              {categories.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <div className="form-group">
            <label>备注</label>
            <input
              placeholder="可选，写下来更好找"
              value={form.note}
              onChange={(event) => setForm({ ...form, note: event.target.value })}
            />
          </div>
          <div className="form-group">
            <label>时间</label>
            <input
              type="datetime-local"
              value={form.time}
              onChange={(event) => setForm({ ...form, time: event.target.value })}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
