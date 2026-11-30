import type { TransactionDto } from "../api/types.js";

/** 洞察引擎（纯前端）：基于现有交易流水实时计算，不改接口。 */
export type InsightKind = "trend" | "category" | "timing" | "frequency";
export type InsightFeedback = "helpful" | "inaccurate" | "hidden";

export interface Insight {
  readonly kind: InsightKind;
  readonly title: string;
  readonly detail: string;
  readonly basis: readonly TransactionDto[];
}

export interface WeeklyReview {
  readonly label: string;
  readonly expense: number;
  readonly income: number;
  readonly count: number;
  readonly top: readonly { category: string; amount: number }[];
  readonly biggest: { category: string; amount: number } | null;
}

const FEEDBACK_KEY = "cb_insight_feedback";

export function loadFeedback(): Record<string, InsightFeedback> {
  try {
    const raw = localStorage.getItem(FEEDBACK_KEY);
    return raw === null ? {} : (JSON.parse(raw) as Record<string, InsightFeedback>);
  } catch {
    return {};
  }
}

export function saveFeedback(map: Record<string, InsightFeedback>): void {
  try {
    localStorage.setItem(FEEDBACK_KEY, JSON.stringify(map));
  } catch {
    // 存储不可用时静默忽略
  }
}

function money(value: number): string {
  return value.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function isExpense(txn: TransactionDto): boolean {
  return txn.type === "EXPENSE";
}

function dayStart(offsetDays: number): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offsetDays);
  return date;
}

function expensesBetween(
  txns: readonly TransactionDto[],
  from: Date,
  to: Date,
): TransactionDto[] {
  return txns.filter((txn) => {
    const date = new Date(txn.transaction_time);
    return isExpense(txn) && date >= from && date < to;
  });
}

function sum(txns: readonly TransactionDto[]): number {
  return txns.reduce((total, txn) => total + txn.amount, 0);
}

/** 计算洞察：环比、分类集中度、消费时段、记账节奏。 */
export function computeInsights(txns: readonly TransactionDto[]): Insight[] {
  const today = dayStart(0);
  const weekAgo = dayStart(-7);
  const twoWeeksAgo = dayStart(-14);
  const monthAgo = dayStart(-30);

  const thisWeek = expensesBetween(txns, weekAgo, today);
  const lastWeek = expensesBetween(txns, twoWeeksAgo, weekAgo);
  const month = expensesBetween(txns, monthAgo, today);

  const insights: Insight[] = [];

  const thisTotal = sum(thisWeek);
  const lastTotal = sum(lastWeek);
  if (thisWeek.length > 0 && lastWeek.length > 0 && lastTotal > 0) {
    const diff = thisTotal - lastTotal;
    const pct = Math.round((Math.abs(diff) / lastTotal) * 100);
    if (pct >= 10) {
      insights.push({
        kind: "trend",
        title: diff > 0 ? "近 7 天支出上涨" : "近 7 天支出下降",
        detail:
          diff > 0
            ? `近 7 天花了 ¥${money(thisTotal)}，比上一周多了 ${pct}%。`
            : `近 7 天花了 ¥${money(thisTotal)}，比上一周少了 ${pct}%。`,
        basis: thisWeek.slice(0, 3),
      });
    }
  }

  if (month.length > 0) {
    const byCategory = new Map<string, number>();
    for (const txn of month) {
      byCategory.set(txn.category, (byCategory.get(txn.category) ?? 0) + txn.amount);
    }
    const total = sum(month);
    const top = [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top !== undefined && total > 0) {
      const pct = Math.round((top[1] / total) * 100);
      if (pct >= 30) {
        insights.push({
          kind: "category",
          title: "花钱最集中的分类",
          detail: `近 30 天「${top[0]}」占了支出的 ${pct}%。`,
          basis: month.filter((txn) => txn.category === top[0]).slice(0, 3),
        });
      }
    }
  }

  if (month.length >= 5) {
    const slotOf = (hour: number): string => {
      if (hour >= 5 && hour < 11) return "早上";
      if (hour >= 11 && hour < 14) return "中午";
      if (hour >= 14 && hour < 18) return "下午";
      return "晚上";
    };
    const bySlot = new Map<string, number>();
    for (const txn of month) {
      const slot = slotOf(new Date(txn.transaction_time).getHours());
      bySlot.set(slot, (bySlot.get(slot) ?? 0) + txn.amount);
    }
    const topSlot = [...bySlot.entries()].sort((a, b) => b[1] - a[1])[0];
    if (topSlot !== undefined) {
      insights.push({
        kind: "timing",
        title: "消费时段",
        detail: `近 30 天你在「${topSlot[0]}」花钱最多，共 ¥${money(topSlot[1])}。`,
        basis: month.slice(0, 3),
      });
    }
  }

  if (thisWeek.length > 0) {
    const days = new Set(thisWeek.map((txn) => new Date(txn.transaction_time).toDateString())).size;
    insights.push({
      kind: "frequency",
      title: "记账节奏",
      detail: `近 7 天记了 ${thisWeek.length} 笔支出，覆盖 ${days} 天。`,
      basis: thisWeek.slice(0, 3),
    });
  }

  return insights;
}

/** 本周一 00:00（周日视为上一周）。 */
export function currentMonday(): Date {
  const date = dayStart(0);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

/** 汇总某一周（周一 00:00 起 7 天）的支出/收入/分类。 */
export function computeWeeklyReview(txns: readonly TransactionDto[], monday: Date): WeeklyReview {
  const nextMonday = new Date(monday);
  nextMonday.setDate(monday.getDate() + 7);

  const week = txns.filter((txn) => {
    const date = new Date(txn.transaction_time);
    return date >= monday && date < nextMonday;
  });

  const expense = sum(week.filter(isExpense));
  const income = sum(week.filter((txn) => txn.type === "INCOME"));

  const byCategory = new Map<string, number>();
  for (const txn of week.filter(isExpense)) {
    byCategory.set(txn.category, (byCategory.get(txn.category) ?? 0) + txn.amount);
  }
  const top = [...byCategory.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([category, amount]) => ({ category, amount }));

  const lastDay = new Date(nextMonday);
  lastDay.setDate(lastDay.getDate() - 1);
  const label = `${monday.getMonth() + 1}.${monday.getDate()}–${lastDay.getMonth() + 1}.${lastDay.getDate()}`;

  return { label, expense, income, count: week.length, top, biggest: top[0] ?? null };
}
