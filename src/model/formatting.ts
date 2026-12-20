import type { BorderEdge, BorderLine, BorderPreset, CellBorders, MergeMode, WrapMode } from "./formatting-types";
import type { Merge, Op, Style, TabData } from "./types";
import { cellId, rectArea, type Rect } from "../engine/address";
import { newId } from "./state";

export const PALETTE_COLOURS = {
	graphite: { label: "Graphite", textRgb: "374151", fillRgb: "CBD5E1" },
	silver: { label: "Silver", textRgb: "64748B", fillRgb: "E2E8F0" },
	coral: { label: "Coral", textRgb: "9F1239", fillRgb: "FECDD3" },
	orange: { label: "Orange", textRgb: "9A3412", fillRgb: "FED7AA" },
	lime: { label: "Lime", textRgb: "3F6212", fillRgb: "D9F99D" },
	teal: { label: "Teal", textRgb: "115E59", fillRgb: "99F6E4" },
	cyan: { label: "Cyan", textRgb: "155E75", fillRgb: "A5F3FC" },
	indigo: { label: "Indigo", textRgb: "3730A3", fillRgb: "C7D2FE" },
	violet: { label: "Violet", textRgb: "5B21B6", fillRgb: "DDD6FE" },
	rose: { label: "Pink", textRgb: "9D174D", fillRgb: "FBCFE8" },
} as const;

export const BORDER_EDGES = ["top", "right", "bottom", "left"] as const;
export const BORDER_STROKES = ["thin", "medium", "dashed", "dotted", "double"] as const;
export const LEGACY_BORDER: BorderLine = { stroke: "thin" };

export function wrapMode(style: Style | undefined): WrapMode {
	if (style?.w) return "wrap";
	return style?.ov ? "overflow" : "clip";
}

export function withWrapMode(style: Style, mode: WrapMode): Style {
	const { w: _wrap, ov: _overflow, ...next } = style;
	if (mode === "wrap") next.w = 1;
	if (mode === "overflow") next.ov = 1;
	return next;
}

export function cellBorders(style: Style | undefined): CellBorders {
	return style?.edges ?? (style?.bd ? { right: LEGACY_BORDER, bottom: LEGACY_BORDER } : {});
}

export function borderEdgesAt(preset: BorderPreset, rect: Rect, r: number, c: number): BorderEdge[] {
	const edges: BorderEdge[] = [];
	const outer = preset === "all" || preset === "outer";
	const insideRows = preset === "all" || preset === "inner" || preset === "horizontal";
	const insideCols = preset === "all" || preset === "inner" || preset === "vertical";
	if ((outer || preset === "top") && r === rect.r1) edges.push("top");
	if ((outer || preset === "left") && c === rect.c1) edges.push("left");
	if (r === rect.r2 ? outer || preset === "bottom" : insideRows) edges.push("bottom");
	if (c === rect.c2 ? outer || preset === "right" : insideCols) edges.push("right");
	return edges;
}

export function borderOps(tab: string, rect: Rect, cells: TabData, preset: BorderPreset, line: BorderLine): Op[] {
	const ops: Op[] = [];
	for (let r = rect.r1; r <= rect.r2; r += 1) {
		for (let c = rect.c1; c <= rect.c2; c += 1) {
			const previous = cells.get(cellId(r, c))?.s;
			const { bd: _legacy, edges: _edges, ...rest } = previous ?? {};
			const style: Style = rest;
			if (preset === "clear") {
				if (!previous?.edges && !previous?.bd) continue;
			} else {
				const selected = borderEdgesAt(preset, rect, r, c);
				if (!selected.length) continue;
				style.edges = { ...cellBorders(previous) };
				for (const edge of selected) style.edges[edge] = line;
			}
			ops.push({ k: "set", tab, r, c, p: { s: Object.keys(style).length ? style : null } });
		}
	}
	return ops;
}

export const overlaps = (a: Rect, b: Rect) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;

export function mergeRanges(rect: Rect, mode: MergeMode): Merge[] {
	if (rectArea(rect) < 2) return [];
	if (mode === "horizontal") {
		if (rect.c1 === rect.c2) return [];
		return Array.from({ length: rect.r2 - rect.r1 + 1 }, (_, index) => ({ id: newId("mg"), rect: { ...rect, r1: rect.r1 + index, r2: rect.r1 + index } }));
	}
	if (mode === "vertical") {
		if (rect.r1 === rect.r2) return [];
		return Array.from({ length: rect.c2 - rect.c1 + 1 }, (_, index) => ({ id: newId("mg"), rect: { ...rect, c1: rect.c1 + index, c2: rect.c1 + index } }));
	}
	return [{ id: newId("mg"), rect }];
}
