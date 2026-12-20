"use client";

import { useMemo } from "react";
import { chartDomain, shortNumber, smoothPath, steppedPath, type ChartData, type Series } from "../model/chart";
import type { Chart, LegendPlace } from "../model/types";

/** Fill and stroke classes for each series, in order. Written out whole so the styles are generated. */
const PALETTE = [
	{ fill: "fill-accent", stroke: "stroke-accent", swatch: "bg-accent" },
	{ fill: "fill-success-accent", stroke: "stroke-success-accent", swatch: "bg-success-accent" },
	{ fill: "fill-warning", stroke: "stroke-warning", swatch: "bg-warning" },
	{ fill: "fill-danger", stroke: "stroke-danger", swatch: "bg-danger" },
	{ fill: "fill-accent-strong", stroke: "stroke-accent-strong", swatch: "bg-accent-strong" },
	{ fill: "fill-success", stroke: "stroke-success", swatch: "bg-success" },
	{ fill: "fill-danger-strong", stroke: "stroke-danger-strong", swatch: "bg-danger-strong" },
	{ fill: "fill-fg-muted", stroke: "stroke-fg-muted", swatch: "bg-fg-muted" },
];

/** A chart drawn as SVG from already-read data. */
export function ChartView({ chart, data }: { chart: Chart; data: ChartData }) {
	const width = chart.w;
	const place: LegendPlace = chart.legend ?? ((data.series.length > 1 || chart.kind === "pie" || chart.kind === "donut") ? "bottom" : "none");
	const showLegend = place !== "none" && (data.series.length > 1 || chart.kind === "pie" || chart.kind === "donut");
	const sideLegend = showLegend && (place === "left" || place === "right");
	const legendBlock = showLegend && !sideLegend ? 22 : 0;
	const plotW = Math.max(80, width - (sideLegend ? 96 : 0));
	const plotH = Math.max(80, chart.h - legendBlock);
	const dual = chart.kind === "combo" && !!chart.dual && data.series.length > 1;
	const columnData = useMemo(() => (dual ? { ...data, series: data.series.slice(0, -1) } : data), [data, dual]);
	const lineData = useMemo(() => (dual ? { ...data, series: data.series.slice(-1) } : data), [data, dual]);
	const layout = useMemo(() => chartDomain(chart, columnData), [chart, columnData]);
	const lineLayout = useMemo(() => (dual ? chartDomain({ ...chart, kind: "line", stacked: false, percent: false }, lineData) : layout), [chart, dual, lineData, layout]);
	const titleBlock = (chart.title ? 16 : 0) + (chart.subtitle ? 14 : 0);
	const pad = {
		top: 8 + (chart.labels && !layout.percent ? 10 : 0),
		right: 16 + (dual ? 40 : 0),
		bottom: (chart.kind === "scatter" ? 20 : 28) + (chart.xTitle ? 16 : 0),
		left: 44 + (chart.yTitle ? 16 : 0),
	};
	const innerW = Math.max(10, plotW - pad.left - pad.right);
	const innerH = Math.max(10, plotH - pad.top - pad.bottom - titleBlock);
	const top = pad.top + titleBlock;
	const min = layout.low;
	const max = layout.high;
	const horizontal = chart.kind === "bar";
	const scale = (value: number) => (horizontal ? pad.left + ((value - min) / (max - min || 1)) * innerW : top + innerH - ((value - min) / (max - min || 1)) * innerH);
	const lineScale = (value: number) => top + innerH - ((value - lineLayout.low) / (lineLayout.high - lineLayout.low || 1)) * innerH;
	const count = Math.max(1, data.categories.length);
	const step = (horizontal ? innerH : innerW) / count;
	const along = (index: number) => (horizontal ? top + index * step : pad.left + index * step);
	const empty = !data.series.length || !data.categories.length;
	const names = chart.kind === "pie" || chart.kind === "donut" ? data.categories : data.series.map((series) => series.name);
	const totals = data.categories.map((_category, index) => data.series.reduce((sum, series) => sum + (series.values[index] ?? 0), 0));
	const valueAt = (series: Series, index: number): number | null => {
		const value = series.values[index];
		if (value === null || value === undefined) return null;
		if (!layout.percent) return value;
		return totals[index] ? (value / totals[index]) * 100 : 0;
	};

	let marks: React.ReactNode = null;
	if (empty) marks = <text x={plotW / 2} y={plotH / 2} textAnchor="middle" className="fill-fg-muted text-xs">No data in this range</text>;
	else if (chart.kind === "pie" || chart.kind === "donut") {
		const values = (data.series[0]?.values ?? []).map((value) => Math.max(0, value ?? 0));
		const total = values.reduce((sum, value) => sum + value, 0);
		const radius = Math.max(10, Math.min(innerW, innerH) / 2 - (chart.labels ? 12 : 0));
		const cx = pad.left + innerW / 2;
		const cy = top + innerH / 2;
		const hole = chart.kind === "donut" ? radius * 0.58 : 0;
		let angle = -Math.PI / 2;
		const slices = values.filter((value) => value > 0).length;
		marks = total <= 0 ? <text x={cx} y={cy} textAnchor="middle" className="fill-fg-muted text-xs">No positive values</text> : values.map((value, index) => {
			const sweep = (value / total) * Math.PI * 2;
			const from = angle;
			angle += sweep;
			if (value === 0) return null;
			const large = sweep > Math.PI ? 1 : 0;
			const end = angle;
			const ring = hole > 0;
			const path = slices === 1
				? ring
					? `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} L ${cx - 0.01} ${cy - hole} A ${hole} ${hole} 0 1 0 ${cx} ${cy - hole} Z`
					: `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} Z`
				: ring
					? `M ${cx + radius * Math.cos(from)} ${cy + radius * Math.sin(from)} A ${radius} ${radius} 0 ${large} 1 ${cx + radius * Math.cos(end)} ${cy + radius * Math.sin(end)} L ${cx + hole * Math.cos(end)} ${cy + hole * Math.sin(end)} A ${hole} ${hole} 0 ${large} 0 ${cx + hole * Math.cos(from)} ${cy + hole * Math.sin(from)} Z`
					: `M ${cx} ${cy} L ${cx + radius * Math.cos(from)} ${cy + radius * Math.sin(from)} A ${radius} ${radius} 0 ${large} 1 ${cx + radius * Math.cos(end)} ${cy + radius * Math.sin(end)} Z`;
			const mid = from + sweep / 2;
			const labelR = ring ? (radius + hole) / 2 : radius * 0.62;
			return (
				<g key={index}>
					<path d={path} className={PALETTE[index % PALETTE.length].fill + " stroke-surface"} strokeWidth={1}><title>{`${data.categories[index]}: ${shortNumber(value)}`}</title></path>
					{chart.labels && sweep > 0.35 && <text x={cx + labelR * Math.cos(mid)} y={cy + labelR * Math.sin(mid)} textAnchor="middle" className="fill-surface text-xs">{Math.round((value / total) * 100)}%</text>}
				</g>
			);
		});
	} else {
		const grid = layout.ticks.map((tick) => horizontal
			? <g key={tick}>{chart.grid !== false && <line x1={scale(tick)} x2={scale(tick)} y1={top} y2={top + innerH} className="stroke-line" />}<text x={scale(tick)} y={top + innerH + 14} textAnchor="middle" className="fill-fg-muted text-xs">{shortNumber(tick)}</text></g>
			: <g key={"y" + tick}>{chart.grid !== false && <line x1={pad.left} x2={pad.left + innerW} y1={scale(tick)} y2={scale(tick)} className="stroke-line" />}<text x={pad.left - 6} y={scale(tick) + 4} textAnchor="end" className="fill-fg-muted text-xs">{shortNumber(tick)}</text></g>);
		const labelEvery = Math.max(1, Math.ceil(count / Math.max(2, Math.floor((horizontal ? innerH / 14 : innerW / 56)))));
		const labels = data.categories.map((name, index) => (index % labelEvery ? null : horizontal
			? <text key={index} x={pad.left - 6} y={along(index) + step / 2 + 4} textAnchor="end" className="fill-fg-muted text-xs">{name.length > 8 ? name.slice(0, 7) + "…" : name}</text>
			: <text key={index} x={along(index) + step / 2} y={top + innerH + 16} textAnchor="middle" className="fill-fg-muted text-xs">{name.length > 9 ? name.slice(0, 8) + "…" : name}</text>));
		const zero = scale(0);
		const columnSeries = chart.kind === "combo" && data.series.length > 1 ? data.series.slice(0, -1) : data.series;
		const lineSeries = chart.kind === "combo" && data.series.length > 1 ? data.series.slice(-1) : [];
		const bars = chart.kind === "column" || chart.kind === "bar" || chart.kind === "histogram" || chart.kind === "combo";
		const body: React.ReactNode[] = [];
		if (bars && chart.kind !== "line") {
			const drawn = chart.kind === "combo" ? columnSeries : data.series;
			const groups = layout.stacked || chart.kind === "histogram" ? 1 : drawn.length;
			const inner = step * (chart.kind === "histogram" ? 0.98 : 0.76);
			const each = inner / Math.max(1, groups);
			data.categories.forEach((_category, i) => {
				let positive = 0;
				let negative = 0;
				drawn.forEach((series, s) => {
					const shown = valueAt(series, i);
					if (shown === null) return;
					const from = layout.stacked ? (shown >= 0 ? positive : negative) : 0;
					const to = from + shown;
					if (layout.stacked) {
						if (shown >= 0) positive = to;
						else negative = to;
					}
					const a = scale(from);
					const b = scale(to);
					const offset = along(i) + (step - inner) / 2 + (layout.stacked || chart.kind === "histogram" ? 0 : s * each);
					const tip = `${series.name}, ${data.categories[i]}: ${shortNumber(series.values[i] ?? 0)}`;
					body.push(horizontal
						? <rect key={i + ":" + s} x={Math.min(a, b)} y={offset} width={Math.abs(b - a)} height={Math.max(1, each - 1)} className={PALETTE[s % PALETTE.length].fill}><title>{tip}</title></rect>
						: <rect key={i + ":" + s} x={offset} y={Math.min(a, b)} width={Math.max(1, each - 1)} height={Math.abs(b - a)} className={PALETTE[s % PALETTE.length].fill}><title>{tip}</title></rect>);
					if (chart.labels) {
						const label = shortNumber(layout.percent ? shown : series.values[i] ?? 0);
						const inside = layout.stacked;
						body.push(horizontal
							? <text key={"t" + i + ":" + s} x={inside ? (a + b) / 2 : Math.max(a, b) + 4} y={offset + each / 2} textAnchor={inside ? "middle" : "start"} className={(inside ? "fill-surface" : "fill-fg-muted") + " text-xs"}>{label}</text>
							: <text key={"t" + i + ":" + s} x={offset + each / 2} y={inside ? (a + b) / 2 : Math.min(a, b) - 3} textAnchor="middle" className={(inside ? "fill-surface" : "fill-fg-muted") + " text-xs"}>{label}</text>);
					}
				});
			});
		}
		if (chart.kind === "scatter") {
			const xs = data.categories.map((_category, i) => data.xs[i] ?? i + 1);
			const real = xs.filter((x): x is number => x !== null);
			const xmin = Math.min(...real, 0);
			const xmax = Math.max(...real, 1);
			data.series.forEach((series, s) => series.values.forEach((value, i) => {
				const x = xs[i];
				if (value === null || x === undefined) return;
				const cx = pad.left + ((x - xmin) / (xmax - xmin || 1)) * innerW;
				const cy = scale(value);
				body.push(<circle key={s + ":" + i} cx={cx} cy={cy} r={3.5} className={PALETTE[s % PALETTE.length].fill}><title>{`${series.name}: ${shortNumber(x)}, ${shortNumber(value)}`}</title></circle>);
				if (chart.labels) body.push(<text key={"t" + s + ":" + i} x={cx + 5} y={cy - 4} className="fill-fg-muted text-xs">{shortNumber(value)}</text>);
			}));
		}
		const lines = chart.kind === "combo" ? lineSeries.map((series) => ({ series, index: data.series.length - 1 })) : (chart.kind === "line" || chart.kind === "area") ? data.series.map((series, index) => ({ series, index })) : [];
		if (lines.length) {
			const area = chart.kind === "area";
			const running = data.categories.map(() => 0);
			const curved = !!chart.smooth && !layout.stacked && !chart.step;
			const stepped = !!chart.step && !layout.stacked;
			for (const { series, index } of lines) {
				const points: [number, number][] = [];
				const lows: number[] = [];
				const pointIndex: number[] = [];
				series.values.forEach((_value, i) => {
					const shown = chart.kind === "combo" && dual ? series.values[i] : valueAt(series, i);
					if (shown === null) return;
					const base = layout.stacked && chart.kind !== "combo" ? running[i] : 0;
					if (layout.stacked && chart.kind !== "combo") running[i] += shown;
					points.push([along(i) + step / 2, (chart.kind === "combo" && dual ? lineScale : scale)(base + shown)]);
					lows.push(scale(base));
					pointIndex.push(i);
				});
				if (!points.length) return;
				const line = curved ? smoothPath(points) : stepped ? steppedPath(points) : points.map(([x, y], i) => (i ? "L" : "M") + x + " " + y).join(" ");
				if (area) {
					const back = points.map(([x], i) => `L${x} ${lows[i]}`).reverse().join(" ");
					body.push(<path key={"a" + index} d={`${line} ${back} Z`} className={PALETTE[index % PALETTE.length].fill + " opacity-40"} />);
				}
				body.push(<path key={"l" + index} d={line} fill="none" strokeWidth={2} className={PALETTE[index % PALETTE.length].stroke} />);
				if (!area) points.forEach(([x, y], i) => {
					const source = pointIndex[i];
					body.push(<circle key={index + ":" + source} cx={x} cy={y} r={2.5} className={PALETTE[index % PALETTE.length].fill}><title>{`${series.name}, ${data.categories[source]}: ${shortNumber(series.values[source] ?? 0)}`}</title></circle>);
					if (chart.labels) body.push(<text key={"t" + index + ":" + source} x={x} y={y - 6} textAnchor="middle" className="fill-fg-muted text-xs">{shortNumber(series.values[source] ?? 0)}</text>);
				});
			}
		}
		marks = (
			<>
				{grid}
				{dual && lineLayout.ticks.map((tick) => <text key={"r" + tick} x={pad.left + innerW + 4} y={lineScale(tick) + 4} className="fill-fg-muted text-xs">{shortNumber(tick)}</text>)}
				{chart.kind !== "scatter" && labels}
				{body}
				{!horizontal && min < 0 && max > 0 && <line x1={pad.left} x2={pad.left + innerW} y1={zero} y2={zero} className="stroke-line-strong" />}
				{chart.yTitle && <text x={11} y={top + innerH / 2} textAnchor="middle" transform={`rotate(-90 11 ${top + innerH / 2})`} className="fill-fg-muted text-xs">{chart.yTitle}</text>}
				{chart.xTitle && <text x={pad.left + innerW / 2} y={top + innerH + (chart.kind === "scatter" ? 28 : 34)} textAnchor="middle" className="fill-fg-muted text-xs">{chart.xTitle}</text>}
			</>
		);
	}

	const legend = showLegend && !empty && (
		<ul className={"flex gap-x-3 gap-y-0.5 px-2 text-xs text-fg-muted " + (sideLegend ? "w-24 shrink-0 flex-col justify-center" : "flex-wrap justify-center")}>
			{names.slice(0, 12).map((name, index) => <li key={index} className="flex items-center gap-1"><span aria-hidden className={"inline-block size-2 shrink-0 rounded-sm " + PALETTE[index % PALETTE.length].swatch} />{name}</li>)}
		</ul>
	);

	return (
		<div className={"flex h-full w-full " + (place === "left" ? "flex-row" : place === "right" ? "flex-row-reverse" : place === "top" ? "flex-col-reverse" : "flex-col")}>
			<svg role="img" aria-label={chart.title || "Chart"} viewBox={`0 0 ${plotW} ${plotH}`} width={plotW} height={plotH} className="shrink-0">
				{chart.title && <text x={plotW / 2} y={14} textAnchor="middle" className="fill-fg text-sm font-medium">{chart.title}</text>}
				{chart.subtitle && <text x={plotW / 2} y={chart.title ? 28 : 14} textAnchor="middle" className="fill-fg-muted text-xs">{chart.subtitle}</text>}
				{marks}
			</svg>
			{legend}
		</div>
	);
}
