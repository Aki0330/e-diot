import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { ScatterChart } from "echarts/charts";
import { TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([ScatterChart, TooltipComponent, CanvasRenderer]);

export interface HexDatum {
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

export interface HexChartProps {
  readonly data: readonly HexDatum[];
  readonly onSelect?: (label: string) => void;
}

/** 六边形符号（SVG path，中心朝上） */
const HEX_PATH =
  "path://M0,-1 L0.866,-0.5 L0.866,0.5 L0,1 L-0.866,0.5 L-0.866,-0.5 Z";

interface HexPoint {
  readonly x: number;
  readonly y: number;
}

/** 按六角密铺生成中心坐标：从内圈向外圈扩散，尽量紧凑 */
function hexLayout(count: number): HexPoint[] {
  const gapX = Math.sqrt(3);
  const gapY = 1.5;
  const points: HexPoint[] = [];
  let ring = 0;
  while (points.length < count) {
    const candidates: { x: number; y: number; d: number }[] = [];
    for (let q = -ring; q <= ring; q += 1) {
      for (let r = -ring; r <= ring; r += 1) {
        if (Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r)) !== ring) continue;
        const x = gapX * (q + r / 2);
        const y = gapY * r;
        candidates.push({ x, y, d: Math.hypot(x, y) });
      }
    }
    candidates.sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y);
    for (const c of candidates) {
      if (points.length >= count) break;
      points.push({ x: c.x, y: c.y });
    }
    ring += 1;
  }
  // 居中对齐：减去质心，让蜂窝中心落在原点
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  return points.map((p) => ({ x: p.x - cx, y: p.y - cy }));
}

/**
 * 六边形蜂窝图：按金额降序排布为正六边形蜂窝，面积越大金额越高。
 * 用 ECharts scatter + 自定义六边形 symbol 实现。
 */
export function HexChart({ data, onSelect }: HexChartProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const el = ref.current;
    if (el === null || data.length === 0) return;

    const chart = echarts.init(el);
    const sorted = [...data].sort((a, b) => b.value - a.value);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    if (first === undefined || last === undefined) return;
    const max = first.value;
    const min = last.value;
    const points = hexLayout(sorted.length);

    const sizeMin = 22;
    const sizeMax = 68;
    const scale = (v: number): number =>
      sorted.length <= 1 || max === min
        ? 42
        : sizeMin + ((v - min) / (max - min)) * (sizeMax - sizeMin);

    const seriesData = sorted.map((d, i) => {
      const pt = points[i] ?? { x: 0, y: 0 };
      return {
        value: [pt.x, pt.y] as [number, number],
        category: d.label,
        amount: d.value,
        color: d.color,
        symbolSize: scale(d.value),
      };
    });

    // 计算点的实际范围，设置对称坐标让蜂窝居中
    const allX = seriesData.map((d) => d.value[0]);
    const allY = seriesData.map((d) => d.value[1]);
    const maxAbs = Math.max(
      ...allX.map((v) => Math.abs(v)),
      ...allY.map((v) => Math.abs(v)),
      2,
    );
    const padExtent = maxAbs + 2;

    chart.setOption({
      animationDurationUpdate: 300,
      tooltip: {
        trigger: "item",
        formatter: (p: unknown) => {
          const it = p as { data?: { category?: string; amount?: number } };
          const cat = it.data?.category ?? "";
          const amt = it.data?.amount ?? 0;
          return `${cat}<br/>¥${Number(amt).toLocaleString("zh-CN")}`;
        },
        backgroundColor: "rgba(255,255,255,0.96)",
        borderColor: "#e3e8ef",
        textStyle: { color: "#111827" },
      },
      xAxis: { show: false, type: "value", min: -padExtent, max: padExtent },
      yAxis: { show: false, type: "value", min: -padExtent, max: padExtent },
      grid: { left: 16, right: 16, top: 16, bottom: 16 },
      series: [
        {
          type: "scatter",
          symbol: HEX_PATH,
          symbolSize: (datum: unknown): number => {
            const it = datum as { symbolSize?: number };
            return it.symbolSize ?? 40;
          },
          label: {
            show: true,
            position: "inside",
            formatter: (p: unknown) => (p as { data?: { category?: string } }).data?.category ?? "",
            fontSize: 11,
            color: "#fff",
          },
          itemStyle: {
            color: (p: unknown) => (p as { data?: { color?: string } }).data?.color ?? "#9ca3af",
          },
          emphasis: { scale: 1.15 },
          data: seriesData,
        },
      ],
    });

    chart.on("click", (params: unknown) => {
      const p = params as { data?: { category?: string } };
      const cat = p.data?.category;
      if (cat !== undefined) onSelectRef.current?.(cat);
    });

    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.dispose();
    };
  }, [data]);

  return <div ref={ref} className="hex-chart" style={{ height: 260 }} />;
}
