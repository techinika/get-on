"use client";

import { useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, Star } from "lucide-react";
import { getSparklines } from "@/lib/stats/reader";

type SparklineProps = {
  projectId: string;
  sparklineDays: number;
};

export function Sparkline({ projectId, sparklineDays }: SparklineProps) {
  const [points, setPoints] = useState<Array<number | null>>([]);
  const [trend, setTrend] = useState<"up" | "down" | "steady" | "new" | "collecting">(
    "collecting",
  );

  useEffect(() => {
    if (!projectId) return;

    const fetchSparklines = async () => {
      try {
        const results = await getSparklines([projectId], sparklineDays);
        const result = results.find((item) => item.projectId === projectId);

        if (result) {
          setPoints(result.points);
          setTrend(result.trend);
        }
      } catch (e) {
        console.warn("Failed to fetch sparkline data", e);
      }
    };

    fetchSparklines();
  }, [projectId, sparklineDays]);

  if (!points || points.length === 0) {
    return (
      <p className="text-[12px] text-text-muted italic">
        Collecting data
      </p>
    );
  }

  if (points.length < 2) {
    return null;
  }

  const width = points.length * 2 + 30;
  const height = 32;
  const margin = { top: 4, right: 20, bottom: 4, left: 20 };
  const chartWidth = width - margin.left - margin.right;
  const chartHeight = height - margin.top - margin.bottom;

  const values = points.filter((p): p is number => p !== null && !Number.isNaN(p));
  if (values.length === 0) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(max - min, 1);
  const totalVisits = values.reduce((sum, val) => sum + val, 0);

  let d = "";
  let seenFirstPoint = false;
  let lastCoords: { x: number; y: number } | null = null;
  points.forEach((point, i) => {
    if (point === null || Number.isNaN(point)) return;
    const x = margin.left + (i / (points.length - 1)) * chartWidth;
    const y = margin.top + ((max - point) / range) * chartHeight;
    if (!seenFirstPoint) {
      d += `M ${x} ${y}`;
      seenFirstPoint = true;
    } else {
      d += ` L ${x} ${y}`;
    }
    lastCoords = { x, y };
  });

  if (!d) return null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Visits for the last ${sparklineDays} days: ${totalVisits} visits, ${trend}`}
    >
      <path d={d} stroke="var(--primary)" strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      {lastCoords ? (
        <circle cx={(lastCoords as { x: number; y: number }).x} cy={(lastCoords as { x: number; y: number }).y} r={3.5} fill="var(--primary)" />
      ) : null}
    </svg>
  );
}

/**
 * TrendBadge - shows the trend direction for a website's sparkline.
 */
type TrendBadgeProps = {
  projectId: string;
};

export function TrendBadge({ projectId }: TrendBadgeProps) {
  const [points, setPoints] = useState<Array<number | null>>([]);
  const [trend, setTrend] = useState<"up" | "down" | "steady" | "new" | "collecting">(
    "collecting",
  );

  useEffect(() => {
    if (!projectId) return;

    const checkTrend = async () => {
      try {
        const results = await getSparklines([projectId], 30);
        const result = results.find((item) => item.projectId === projectId);

        if (result) {
          setPoints(result.points);
          setTrend(result.trend);
        }
      } catch (e) {
        console.warn("Failed to fetch trend data", e);
      }
    };

    checkTrend();
  }, [projectId]);

  if (trend === "collecting") {
    return (
      <span className="text-[12px] text-neutral hover:underline">
        Collecting data
      </span>
    );
  }

  const trendConfig: Record<
    Exclude<typeof trend, "collecting">,
    { badgeClass: string; label: string; Icon: typeof ArrowUpRight }
  > = {
    up: { badgeClass: "accent soft text-success", label: "Up", Icon: ArrowUpRight },
    down: { badgeClass: "neutral text-text", label: "Down", Icon: ArrowDownRight },
    steady: { badgeClass: "neutral text-text", label: "Steady", Icon: Minus },
    new: { badgeClass: "accent soft text-text", label: "New", Icon: Star },
  };

  const t = trendConfig[trend] ?? trendConfig.steady;
  const numericPoints = points.filter((p): p is number => p !== null && !Number.isNaN(p));
  const firstVal = numericPoints[0] ?? 0;
  const lastVal = numericPoints[numericPoints.length - 1] ?? 0;
  const changePercent = Math.round(Math.abs(((lastVal - firstVal) / (firstVal || 1)) * 100));
  const IconComponent = t.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] ${t.badgeClass}`}
    >
      <IconComponent className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>
        {t.label} {changePercent > 0 ? `+${changePercent}%` : `${changePercent}%`}
      </span>
    </span>
  );
}