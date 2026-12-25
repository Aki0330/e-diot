import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { PieChart } from "echarts/charts";
import { TooltipComponent, LegendComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([PieChart, TooltipComponent, LegendComponent, CanvasRenderer]);

export interface DonutDatum {
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

export interface DonutChartProps {
  readonly data: readonly DonutDatum[];
  readonly onSelect?: (label: string) => void;
}

/**
 * 环形图（Finmori ExpenseChart 风格）：
 * 中心显示合计，扇区按金额占比着色，hover 高亮 + tooltip。
 * 复用 HexDatum 的数据结构，作为「钱花在哪」的默认视图。
 */
export function DonutChart({ data, onSelect }: DonutChartProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const el = ref.current;
    if (el === null || data.length === 0) return;

    const chart = echarts.init(el);
    const total = data.reduce((s, d) => s + d.value, 0);

    chart.setOption({
      tooltip: {
        trigger: "item",
        formatter: (p: unknown) => {
          const it = p as { name?: string; value?: number; percent?: number };
          const name = it.name ?? "";
          const value = it.value ?? 0;
          const pct = it.percent ?? 0;
          return `${name}<br/>¥${Number(value).toLocaleString("zh-CN")} · ${Math.round(pct)}%`;
        },
        backgroundColor: "rgba(255,255,255,0.96)",
        borderColor: "#e3e8ef",
        textStyle: { color: "#111827" },
      },
      legend: {
        show: true,
        bottom: 0,
        icon: "circle",
        itemWidth: 8,
        itemHeight: 8,
        itemGap: 12,
        textStyle: { color: "#5b6472", fontSize: 11 },
      },
      series: [
        {
          type: "pie",
          radius: ["52%", "76%"],
          center: ["50%", "42%"],
          avoidLabelOverlap: true,
          itemStyle: {
            borderColor: "#fff",
            borderWidth: 2,
            borderRadius: 4,
          },
          label: {
            show: true,
            position: "center",
            formatter: () => `合计\n¥${total.toLocaleString("zh-CN")}`,
            fontSize: 13,
            fontWeight: 700,
            color: "#111827",
            lineHeight: 20,
          },
          emphasis: {
            scale: true,
            scaleSize: 6,
            label: { show: true },
          },
          data: data.map((d) => ({ name: d.label, value: d.value, itemStyle: { color: d.color } })),
        },
      ],
    });

    chart.on("click", (params: unknown) => {
      const p = params as { name?: string };
      if (p.name !== undefined) onSelectRef.current?.(p.name);
    });

    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.dispose();
    };
  }, [data]);

  return <div ref={ref} className="donut-chart" style={{ height: 280 }} />;
}
