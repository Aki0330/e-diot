import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "../api/client.js";
import type { TransactionDto } from "../api/types.js";
import { Modal } from "../components/Modal.js";
import { useToast } from "../components/Toast.js";
import { TxCalendar } from "../components/TxCalendar.js";

export interface TransactionsPageProps {
  readonly active: boolean;
  readonly refreshKey: number;
  readonly onOpenDay?: (dayKey: string) => void;
}

interface AmountFilter {
  readonly min: string;
  readonly max: string;
}

const EMPTY_AMOUNT: AmountFilter = { min: "", max: "" };

interface TxForm {
  readonly type: "EXPENSE" | "INCOME";
  readonly amount: string;
  readonly category: string;
  readonly note: string;
  readonly time: string;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function dayKeyOf(iso: string | null): string {
  if (iso === null) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : isoDate(date);
}

function toLocalInput(iso: string | null): string {
  const date = iso === null ? new Date() : new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 账单页：消费日月历（热力图）+ 搜索筛选 + 手动新增记账，逐笔明细在日二级页 */
export function TransactionsPage({ active, refreshKey, onOpenDay }: TransactionsPageProps) {
  const toast = useToast();
  const [transactions, setTransactions] = useState<readonly TransactionDto[]>([]);
  const [month, setMonth] = useState<Date>(() => startOfMonth(new Date()));
  const [category, setCategory] = useState("全部");
  const [keyword, setKeyword] = useState("");
  const [applied, setApplied] = useState<AmountFilter>(EMPTY_AMOUNT);
  const [draftAmount, setDraftAmount] = useState<AmountFilter>(EMPTY_AMOUNT);
  const [filterOpen, setFilterOpen] = useState(false);
  const searchRef = useRef<HTMLTextAreaElement | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<TxForm>({
    type: "EXPENSE",
    amount: "",
    category: "",
    note: "",
    time: toLocalInput(null),
  });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const from = isoDate(new Date(month.getFullYear(), month.getMonth(), 1));
    const to = isoDate(new Date(month.getFullYear(), month.getMonth() + 1, 0));
    try {
      const response = await api.transactions({ limit: 100, from, to });
      setTransactions(response.transactions);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [month]);

  useEffect(() => {
    if (active) void load();
  }, [active, refreshKey, load]);

  const categories = useMemo(
    () => ["全部", ...new Set(transactions.map((txn) => txn.category))],
    [transactions],
  );

  // 切月后若当前选中的分类在新月份没有数据，自动回到「全部」
  useEffect(() => {
    if (category !== "全部" && !categories.includes(category)) setCategory("全部");
  }, [categories, category]);

  const filtered = useMemo(() => {
    const kw = keyword.trim();
    const min = applied.min === "" ? null : Number(applied.min);
    const max = applied.max === "" ? null : Number(applied.max);
    return transactions.filter((txn) => {
      if (category !== "全部" && txn.category !== category) return false;
      if (
        kw !== "" &&
        !txn.category.includes(kw) &&
        !(txn.note ?? "").includes(kw) &&
        !String(txn.amount).includes(kw)
      ) {
        return false;
      }
      if (min !== null && Number.isFinite(min) && txn.amount < min) return false;
      if (max !== null && Number.isFinite(max) && txn.amount > max) return false;
      return true;
    });
  }, [transactions, category, keyword, applied]);

  const filterParts: string[] = [];
  if (category !== "全部") filterParts.push(category);
  if (keyword.trim() !== "") filterParts.push(`“${keyword.trim()}”`);
  if (applied.min !== "" || applied.max !== "") filterParts.push("金额区间");
  const filterSummary = filterParts.length > 0 ? filterParts.join(" · ") : "全部流水";
  const filterCount = filterParts.length;
  const hasFilter = filterCount > 0;

  const resetAll = (): void => {
    setKeyword("");
    setCategory("全部");
    setApplied(EMPTY_AMOUNT);
    setDraftAmount(EMPTY_AMOUNT);
  };

  const openCreate = (): void => {
    setForm({
      type: "EXPENSE",
      amount: "",
      category: "",
      note: "",
      time: toLocalInput(null),
    });
    setFormOpen(true);
  };

  const saveForm = async (): Promise<void> => {
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("请输入有效金额");
    const categoryName = form.category.trim();
    if (categoryName === "") throw new Error("请填写分类");
    const payload = {
      amount,
      type: form.type,
      category: categoryName,
      note: form.note.trim() === "" ? null : form.note.trim(),
      transaction_time: new Date(form.time).toISOString(),
    };
    await api.createTransaction(payload);
    // 正反馈：告诉用户「今天已经记了几笔」，而不是干巴巴一句成功
    const todayKey = isoDate(new Date());
    const todayCount =
      transactions.filter((txn) => dayKeyOf(txn.transaction_time) === todayKey).length + 1;
    const feedback =
      todayCount === 1
        ? "记好了 ✅ 今天的第一笔，好开始"
        : todayCount % 10 === 0
          ? `记好了 ✅ 今天第 ${todayCount} 笔，真勤快`
          : `记好了 ✅ 今天第 ${todayCount} 笔`;
    toast(feedback, "success");
    setFormOpen(false);
    // 记的那笔如果落在别的月份，切到那个月；否则直接刷新当月
    const createdMonth = startOfMonth(new Date(payload.transaction_time));
    if (createdMonth.getTime() !== month.getTime()) setMonth(createdMonth);
    else await load();
  };

  return (
    <div className="page tx-page">
      <div className="page-head">
        <div>
          <p className="eyebrow">TRANSACTIONS · 全部流水</p>
          <h2 className="page-title">账单</h2>
          <p className="page-desc">颜色越深，这天花/赚得越多；点一天看当天明细。</p>
        </div>
        <div className="head-side">
          <button
            type="button"
            className="head-icon-btn"
            aria-label="搜索筛选"
            aria-expanded={filterOpen}
            onClick={() => {
              if (!filterOpen) setDraftAmount(applied);
              setFilterOpen(!filterOpen);
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.3-4.3" />
            </svg>
            {filterCount > 0 && <b className="hib-badge">{filterCount}</b>}
          </button>
          <button
            type="button"
            className="head-icon-btn primary"
            aria-label="记一笔"
            onClick={openCreate}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      </div>

      <div className={`filter-shell${filterOpen ? " open" : ""}`}>
        {filterOpen && (
          <div className="filter-dropdown">
            <label className="search">
              <span className="search-ico">🔎</span>
              <textarea
                ref={(el) => {
                  searchRef.current = el;
                  if (el !== null) {
                    el.style.height = "auto";
                    el.style.height = `${el.scrollHeight}px`;
                  }
                }}
                rows={1}
                value={keyword}
                onChange={(event) => {
                  setKeyword(event.target.value);
                  event.target.style.height = "auto";
                  event.target.style.height = `${event.target.scrollHeight}px`;
                }}
                placeholder="搜备注、分类或金额"
                aria-label="搜索交易"
              />
              {keyword !== "" && (
                <button
                  className="btn-text"
                  type="button"
                  onClick={() => {
                    setKeyword("");
                    if (searchRef.current !== null) {
                      searchRef.current.style.height = "auto";
                    }
                  }}
                >
                  清除
                </button>
              )}
            </label>

            <div className="filter-panel">
              <div className="filter-grid">
                <label>
                  最低金额
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    value={draftAmount.min}
                    onChange={(event) => setDraftAmount({ ...draftAmount, min: event.target.value })}
                  />
                </label>
                <label>
                  最高金额
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="不限"
                    value={draftAmount.max}
                    onChange={(event) => setDraftAmount({ ...draftAmount, max: event.target.value })}
                  />
                </label>
              </div>
              <div className="filter-actions">
                <button
                  className="btn-primary btn-sm"
                  type="button"
                  onClick={() => {
                    setApplied({ ...draftAmount });
                    setFilterOpen(false);
                  }}
                >
                  应用
                </button>
                <button className="btn-ghost btn-sm" type="button" onClick={resetAll}>
                  重置
                </button>
              </div>
            </div>

            <div className="cat-filter">
              {categories.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`chip${category === name ? " on" : ""}`}
                  onClick={() => {
                    setCategory(name);
                    setFilterOpen(false);
                  }}
                >
                  {name}
                  <span className="ct">
                    {name === "全部"
                      ? transactions.length
                      : transactions.filter((txn) => txn.category === name).length}
                  </span>
                </button>
              ))}
            </div>

            <div className="filter-result-row">
              <span className="filter-summary">{filterSummary}</span>
              <span className="filter-result">{filtered.length} 条</span>
              {hasFilter && (
                <button className="btn-text" type="button" onClick={resetAll}>
                  清除
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {error !== null && <p className="profile-hint error">{error}</p>}

      <TxCalendar
        month={month}
        transactions={filtered}
        onMonthChange={setMonth}
        onOpenDay={onOpenDay}
      />

      {formOpen && (
        <Modal
          title="记一笔"
          onClose={() => setFormOpen(false)}
          onConfirm={saveForm}
          confirmLabel="记好了"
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
              list="tx-categories"
              placeholder="如 餐饮"
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
            />
            <datalist id="tx-categories">
              {categories
                .filter((name) => name !== "全部")
                .map((name) => (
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
