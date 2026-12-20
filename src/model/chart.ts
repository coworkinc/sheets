import { isError, toText, type V } from "../engine/values";
import type { Chart, ChartKind, LegendPlace } from "./types";

export const CHART_KINDS = ["column", "bar", "line", "area", "pie", "scatter", "combo", "histogram", "donut"] as const satisfies readonly ChartKind[];
export const LEGEND_PLACES = ["none", "bottom", "top", "left", "right"] as const satisfies readonly LegendPlace[];

export type Series = { name: string; values: (number | null)[] };
export type ChartData = { categories: string[]; series: Series[]; /** Numeric x values, for a scatter chart. */ xs: (number | null)[] };

const asNumber = (value: V): number | null => (typeof value === "number" && Number.isFinite(value) ? value : typeof value === "boolean" ? null : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : null);

/** Reads a chart's data range as categories and series. Columns are series unless `byRow`; with `header`, the first row and column are labels. */
export function chartData(chart: Chart, read: (row: number, col: number) => V): ChartData {
	const { r1, c1, r2, c2 } = chart.rect;
	const rows = r2 - r1 + 1;
	const cols = c2 - c1 + 1;
	const at = (i: number, j: number): V => (chart.byRow ? read(r1 + j, c1 + i) : read(r1 + i, c1 + j));
	// In the series-by-column orientation, `lines` runs down and `fields` across; byRow swaps them.
	const lines = chart.byRow ? cols : rows;
	const fields = chart.byRow ? rows : cols;
	const labelled = chart.header && lines > 1 && fields > 1;
	const firstLine = chart.header && lines > 1 ? 1 : 0;
	const firstField = labelled ? 1 : 0;
	const categories: string[] = [];
	for (let i = firstLine; i < lines; i += 1) categories.push(labelled ? toText(isError(at(i, 0)) ? null : at(i, 0)) || String(i - firstLine + 1) : String(i - firstLine + 1));
	const series: Series[] = [];
	for (let j = firstField; j < fields; j += 1) {
		const values: (number | null)[] = [];
		for (let i = firstLine; i < lines; i += 1) values.push(asNumber(at(i, j)));
		series.push({ name: chart.header && lines > 1 ? toText(isError(at(0, j)) ? null : at(0, j)) || "Series " + (series.length + 1) : "Series " + (series.length + 1), values });
	}
	const xs = chart.kind === "scatter" && labelled ? categories.map((_c, i) => asNumber(at(i + firstLine, 0))) : [];
	if (chart.kind !== "histogram") return { categories, series, xs };
	const values: number[] = [];
	for (const item of series) for (const value of item.values) if (value !== null) values.push(value);
	const bins = histogramBins(values);
	return { categories: bins.categories, series: bins.counts.length ? [{ name: "Count", values: bins.counts }] : [], xs: [] };
}

/** Drops chart options that only repeat the defaults, so a saved chart stays small. */
export function chartOptions(chart: Chart): Chart {
	const next: Chart = { id: chart.id, rect: chart.rect, kind: chart.kind, header: chart.header, at: chart.at, w: chart.w, h: chart.h };
	if (chart.title) next.title = chart.title;
	if (chart.subtitle) next.subtitle = chart.subtitle;
	if (chart.byRow) next.byRow = true;
	if (chart.stacked || chart.percent) next.stacked = true;
	if (chart.percent) next.percent = true;
	if (chart.legend && chart.legend !== "bottom") next.legend = chart.legend;
	if (chart.smooth) next.smooth = true;
	if (chart.step) next.step = true;
	if (chart.labels) next.labels = true;
	if (chart.grid === false) next.grid = false;
	if (chart.dual) next.dual = true;
	if (chart.xTitle) next.xTitle = chart.xTitle;
	if (chart.yTitle) next.yTitle = chart.yTitle;
	if (chart.yMin !== undefined) next.yMin = chart.yMin;
	if (chart.yMax !== undefined) next.yMax = chart.yMax;
	return next;
}

/** Counts values into round intervals. The last interval includes its top edge. */
export function histogramBins(values: number[]): { categories: string[]; counts: number[] } {
	if (!values.length) return { categories: [], counts: [] };
	const min = Math.min(...values);
	const max = Math.max(...values);
	if (min === max) {
		const pad = min === 0 ? 1 : Math.abs(min);
		return { categories: [shortNumber(min - pad) + "–" + shortNumber(max + pad)], counts: [values.length] };
	}
	const edges = niceTicks(min, max, Math.min(8, Math.max(3, Math.round(Math.sqrt(values.length)))));
	if (edges.length < 2) return { categories: [shortNumber(min) + "–" + shortNumber(max)], counts: [values.length] };
	const counts = Array<number>(edges.length - 1).fill(0);
	for (const value of values) {
		let index = value <= edges[0] ? 0 : counts.length - 1;
		for (let i = 0; i < edges.length - 1; i += 1) {
			const last = i === edges.length - 2;
			if (value >= edges[i] && (value < edges[i + 1] || (last && value <= edges[i + 1]))) {
				index = i;
				break;
			}
		}
		counts[index] += 1;
	}
	return { categories: counts.map((_count, i) => shortNumber(edges[i]) + "–" + shortNumber(edges[i + 1])), counts };
}

export type ChartDomain = { low: number; high: number; ticks: number[]; stacked: boolean; percent: boolean };

/** Value-axis domain. Includes zero, unless the chart sets its own minimum or maximum. */
export function chartDomain(chart: Pick<Chart, "kind" | "stacked" | "percent" | "yMin" | "yMax">, data: ChartData): ChartDomain {
	const kind = chart.kind === "histogram" || chart.kind === "combo" ? "column" : chart.kind;
	const stackable = kind === "column" || kind === "bar" || kind === "area";
	const stacked = !!(chart.stacked || chart.percent) && stackable;
	const percent = !!(chart.percent && stacked) && !data.series.some((series) => series.values.some((value) => value !== null && value < 0));
	let low = 0;
	let high = 0;
	if (percent) {
		high = 100;
	} else if (stacked) {
		for (let i = 0; i < data.categories.length; i += 1) {
			let positive = 0;
			let negative = 0;
			for (const series of data.series) {
				const value = series.values[i] ?? 0;
				if (value >= 0) positive += value;
				else negative += value;
			}
			high = Math.max(high, positive);
			low = Math.min(low, negative);
		}
	} else {
		const all = data.series.flatMap((series) => series.values.filter((value): value is number => value !== null));
		if (kind === "scatter") {
			low = all.length ? Math.min(...all, 0) : 0;
			high = all.length ? Math.max(...all, 1) : 1;
		} else if (all.length) {
			low = Math.min(0, ...all);
			high = Math.max(0, ...all);
		}
	}
	const lockMin = chart.yMin !== undefined && Number.isFinite(chart.yMin);
	const lockMax = chart.yMax !== undefined && Number.isFinite(chart.yMax);
	if (lockMin) low = chart.yMin as number;
	if (lockMax) high = chart.yMax as number;
	if (!(high > low)) high = low + 1;
	let ticks = niceTicks(low, high);
	if (lockMin) ticks = ticks.filter((tick) => tick >= low - 1e-8);
	if (lockMax) ticks = ticks.filter((tick) => tick <= high + 1e-8);
	if (lockMin && (ticks[0] === undefined || ticks[0] > low)) ticks.unshift(low);
	if (lockMax && (ticks.at(-1) === undefined || (ticks.at(-1) as number) < high)) ticks.push(high);
	if (ticks.length < 2) ticks = [low, high];
	return { low: ticks[0], high: ticks[ticks.length - 1], ticks, stacked, percent };
}

/** Monotone curve through points, in SVG path syntax. */
export function smoothPath(points: [number, number][]): string {
	if (points.length < 2) return points.length ? `M${points[0][0]} ${points[0][1]}` : "";
	if (points.length === 2) return `M${points[0][0]} ${points[0][1]} L${points[1][0]} ${points[1][1]}`;
	const slopes: number[] = [];
	for (let i = 0; i < points.length - 1; i += 1) {
		const run = points[i + 1][0] - points[i][0] || 1;
		slopes.push((points[i + 1][1] - points[i][1]) / run);
	}
	const tangent = [slopes[0]];
	for (let i = 1; i < points.length - 1; i += 1) tangent.push(slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2);
	tangent.push(slopes[slopes.length - 1]);
	for (let i = 0; i < slopes.length; i += 1) {
		if (slopes[i] === 0) {
			tangent[i] = 0;
			tangent[i + 1] = 0;
			continue;
		}
		const a = tangent[i] / slopes[i];
		const b = tangent[i + 1] / slopes[i];
		const sum = a * a + b * b;
		if (sum > 9) {
			const scale = 3 / Math.sqrt(sum);
			tangent[i] = scale * a * slopes[i];
			tangent[i + 1] = scale * b * slopes[i];
		}
	}
	let path = `M${points[0][0]} ${points[0][1]}`;
	for (let i = 0; i < points.length - 1; i += 1) {
		const run = points[i + 1][0] - points[i][0] || 1;
		path += ` C${points[i][0] + run / 3} ${points[i][1] + tangent[i] * run / 3} ${points[i + 1][0] - run / 3} ${points[i + 1][1] - tangent[i + 1] * run / 3} ${points[i + 1][0]} ${points[i + 1][1]}`;
	}
	return path;
}

/** Horizontal, then vertical, through each point. */
export function steppedPath(points: [number, number][]): string {
	if (!points.length) return "";
	let path = `M${points[0][0]} ${points[0][1]}`;
	for (let i = 1; i < points.length; i += 1) path += ` H${points[i][0]} V${points[i][1]}`;
	return path;
}

/** Round axis values from `min` to `max`, about `count` of them. */
export function niceTicks(min: number, max: number, count = 5): number[] {
	if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
	if (min === max) {
		if (min === 0) return [0, 1];
		[min, max] = min > 0 ? [0, max] : [min, 0];
	}
	const span = max - min;
	const raw = span / Math.max(1, count);
	const power = Math.pow(10, Math.floor(Math.log10(raw)));
	const unit = [1, 2, 2.5, 5, 10].map((step) => step * power).find((step) => step >= raw) ?? 10 * power;
	const start = Math.floor(min / unit) * unit;
	const end = Math.ceil(max / unit) * unit;
	const ticks: number[] = [];
	for (let value = start; value <= end + unit / 1e6; value += unit) ticks.push(Number(value.toPrecision(12)));
	return ticks;
}

export function shortNumber(value: number): string {
	const abs = Math.abs(value);
	if (abs >= 1e9) return Number((value / 1e9).toPrecision(3)) + "B";
	if (abs >= 1e6) return Number((value / 1e6).toPrecision(3)) + "M";
	if (abs >= 1e4) return Number((value / 1e3).toPrecision(3)) + "k";
	return String(Number(value.toPrecision(4)));
}
