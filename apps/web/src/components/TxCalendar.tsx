import { type ReactNode, useMemo } from "react";

import type { TransactionDto } from "../api/types.js";
import { fmt } from "../utils/format.js";

export interface TxCalendarProps {
  readonly month: Date;
  readonly transactions: readonly TransactionDto[];
  readonly onMonthChange: (next: Date) => void;
  readonly onOpenDay?: (dayKey: string) => void;
}

const MONTH_NAMES = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const HEAT_ALPHA = [0.22, 0.4, 0.58, 0.76, 0.95];

interface DayBucket {
  exp: number;
  inc: number;
  count: number;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dayKeyOf(iso: string | null): string | null {
  if (iso === null) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function bucketize(
  transactions: readonly TransactionDto[],
  year: number,
  monthIndex: number,
): Map<number, DayBucket> {
  const map = new Map<number, DayBucket>();
  for (const txn of transactions) {
    const key = dayKeyOf(txn.transaction_time);
    if (key === null) continue;
    const [y, m, d] = key.split("-").map(Number);
    if (y !== year || m !== monthIndex + 1 || d === undefined) continue;
    const cur = map.get(d) ?? { exp: 0, inc: 0, count: 0 };
    if (txn.type === "INCOME") cur.inc += txn.amount;
    else cur.exp += txn.amount;
    cur.count += 1;
    map.set(d, cur);
  }
  return map;
}

/** 账单页 · 消费热力日历：按「收入−支出」净额上色，正数绿（赚得多越深）、负数红（花得多越深） */
export function TxCalendar({ month, transactions, onMonthChange, onOpenDay }: TxCalendarProps) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const monthNumber = monthIndex + 1;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const buckets = useMemo(
    () => bucketize(transactions, year, monthIndex),
    [transactions, year, monthIndex],
  );

  let totalExp = 0;
  let totalInc = 0;
  let maxExp = 0;
  let maxExpDay = 0;
  let maxNet = 0;
  buckets.forEach((bucket, day) => {
    totalExp += bucket.exp;
    totalInc += bucket.inc;
    const net = bucket.inc - bucket.exp;
    if (net > maxNet) maxNet = net;
    if (bucket.exp > maxExp) {
      maxExp = bucket.exp;
      maxExpDay = day;
    }
  });
  const activeDays = buckets.size;

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  const cells: ReactNode[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push(<span key={`blank-${i}`} className="txcal-blank" aria-hidden="true" />);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${year}-${pad(monthNumber)}-${pad(day)}`;
    const bucket = buckets.get(day);
    const isToday = key === todayKey;

    if (bucket === undefined) {
      cells.push(
        <span
          key={key}
          className={`txcal-cell is-empty${isToday ? " is-today" : ""}`}
          aria-label={`${monthNumber} 月 ${day} 日，没有收支`}
        >
          <span className="txcal-num">{day}</span>
        </span>,
      );
      continue;
    }

    const hasExp = bucket.exp > 0;
    const hasInc = bucket.inc > 0;
    // 按「收入 − 支出」的净额决定颜色：净额为正 → 绿（赚），为负 → 红（花）
    // 深浅按各自量级映射：绿看净收入、红看支出，越深代表金额越大
    const net = bucket.inc - bucket.exp;
    const tone: "exp" | "inc" = net > 0 ? "inc" : "exp";
    const ratio =
      tone === "inc" ? (maxNet > 0 ? net / maxNet : 0) : maxExp > 0 ? bucket.exp / maxExp : 0;
    const level = Math.min(4, Math.max(0, Math.floor(ratio * 5)));
    const alpha = HEAT_ALPHA[level] ?? 0.22;

    const parts = [`${monthNumber} 月 ${day} 日`];
    if (hasExp) parts.push(`支出 ¥${fmt(bucket.exp)}`);
    if (hasInc) parts.push(`收入 ¥${fmt(bucket.inc)}`);
    parts.push(`${bucket.count} 笔`);
    const detail = parts.join("，");

    cells.push(
      <button
        key={key}
        type="button"
        className={`txcal-cell tone-${tone}${isToday ? " is-today" : ""}`}
        onClick={onOpenDay === undefined ? undefined : () => onOpenDay(key)}
        aria-label={onOpenDay === undefined ? detail : `${detail}，点击查看明细`}
      >
        <span
          className={`txcal-bubble${tone === "inc" ? " is-inc" : ""}`}
          style={{ opacity: alpha }}
        />
        <span className={`txcal-num${tone === "exp" && level >= 4 ? " on-strong" : ""}`}>
          {day}
        </span>
      </button>,
    );
  }

  const prevMonth = new Date(year, monthIndex - 1, 1);
  const nextMonth = new Date(year, monthIndex + 1, 1);

  return (
    <section className="txcal glass">
      <div className="txcal-top">
        <span className="txcal-month">{MONTH_NAMES[monthIndex] ?? ""}月</span>
        <span className="txcal-side">
          已记 {activeDays}/{daysInMonth} 天
        </span>
      </div>

      <div className="txcal-stats">
        <div>
          <span className="txcal-stat-k">支出</span>
          <b className="txcal-stat-v num">¥{fmt(totalExp)}</b>
        </div>
        <div>
          <span className="txcal-stat-k">收入</span>
          <b className="txcal-stat-v income num">+¥{fmt(totalInc)}</b>
        </div>
      </div>

      <div className="txcal-nav">
        <button
          type="button"
          className="txcal-nav-btn"
          aria-label="上个月"
          onClick={() => onMonthChange(prevMonth)}
        >
          ‹
        </button>
        <span className="txcal-range">
          {monthNumber}.1 – {monthNumber}.{daysInMonth}
        </span>
        <button
          type="button"
          className="txcal-nav-btn"
          aria-label="下个月"
          onClick={() => onMonthChange(nextMonth)}
        >
          ›
        </button>
      </div>

      <div className="txcal-grid">{cells}</div>
      <div className="txcal-week" aria-hidden="true">
        {WEEKDAYS.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>

      {onOpenDay !== undefined && (
        <div className="txcal-hint">红 = 净支出 · 绿 = 净收入 · 点一天看明细</div>
      )}

      <div className="txcal-foot">
        <b className="txcal-max-v num">{maxExp > 0 ? `¥${fmt(maxExp)}` : "—"}</b>
        <span className="txcal-max-k">
          {maxExp > 0 ? `单日最高 · ${monthNumber} 月 ${maxExpDay} 日` : "单日最高"}
        </span>
      </div>
    </section>
  );
}
