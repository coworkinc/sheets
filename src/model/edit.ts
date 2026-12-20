import { cellCol, cellId, cellRow, colName, inRect, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import type { Calc } from "../engine/calc";
import { parseInput } from "../engine/input";
import { shiftFormula } from "../engine/parser";
import { compareValues, isError } from "../engine/values";
import type { Cell, CellPatch, Op, Style, TabData, TabMeta } from "./types";

/** Builds the operation for typing `text` into a cell. The cell takes a number format the text implies. */
export function typeOp(tab: string, r: number, c: number, text: string, current: Cell | undefined): Op {
	const patch: CellPatch = { i: text === "" ? null : text };
	if (current?.image) patch.image = null;
	if (current?.link && text === "") patch.link = null;
	if (text !== "" && !current?.n) {
		const parsed = parseInput(text);
		if (parsed.fmt) patch.n = parsed.fmt;
	}
	return { k: "set", tab, r, c, p: patch, prev: current?.i ?? null };
}

export function clearOps(tab: string, rect: Rect, cells: TabData): Op[] {
	const ops: Op[] = [];
	for (let r = rect.r1; r <= rect.r2; r += 1) {
		for (let c = rect.c1; c <= rect.c2; c += 1) {
			const cell = cells.get(cellId(r, c));
			if (cell?.i !== undefined || cell?.image) ops.push({ k: "set", tab, r, c, p: { i: null, ...(cell.link && { link: null }), ...(cell.image && { image: null }) }, prev: cell.i ?? null });
		}
	}
	return ops;
}

export function styleOps(tab: string, rect: Rect, cells: TabData, change: (style: Style) => Style | undefined): Op[] {
	const ops: Op[] = [];
	// A whole sheet is millions of cells. Walk the ones that exist; the sheet style covers the rest.
	if ((rect.r2 - rect.r1 + 1) * (rect.c2 - rect.c1 + 1) > 50_000) {
		for (const [id, cell] of cells) {
			const r = cellRow(id);
			const c = cellCol(id);
			if (!inRect(rect, r, c)) continue;
			ops.push({ k: "set", tab, r, c, p: { s: tidyStyle(change({ ...(cell.s ?? {}) })) } });
		}
		return ops;
	}
	for (let r = rect.r1; r <= rect.r2; r += 1) {
		for (let c = rect.c1; c <= rect.c2; c += 1) {
			ops.push({ k: "set", tab, r, c, p: { s: tidyStyle(change({ ...(cells.get(cellId(r, c))?.s ?? {}) })) } });
		}
	}
	return ops;
}

/** A cell's own style wins; everything else comes from the sheet. */
export function mergedStyle(sheet: Style | undefined, cell: Style | undefined): Style | undefined {
	if (!sheet) return cell;
	if (!cell) return sheet;
	return { ...sheet, ...cell };
}

const coversWholeSheet = (rect: Rect) => rect.r1 === 0 && rect.c1 === 0 && rect.r2 >= MAX_ROWS - 1 && rect.c2 >= MAX_COLS - 1;

function tidyStyle(style: Style | undefined): Style | null {
	if (!style) return null;
	const next: Style = {};
	for (const key of Object.keys(style).sort() as (keyof Style)[]) {
		if (style[key] !== undefined) (next as Record<string, unknown>)[key] = style[key];
	}
	return Object.keys(next).length ? next : null;
}

/** Drops keys the sheet style already provides, so a cell keeps only what it sets itself. */
function withoutSheetStyle(style: Style | null, sheet: Style | null): Style | null {
	if (!style || !sheet) return style;
	const next: Style = { ...style };
	for (const key of Object.keys(sheet) as (keyof Style)[]) {
		if (JSON.stringify(next[key]) === JSON.stringify(sheet[key])) delete next[key];
	}
	return tidyStyle(next);
}

/**
 * Formats a selection. The whole sheet is one style on the tab, plus a touch-up for cells that already
 * have their own, instead of an edit for every empty cell.
 */
export function selectionStyleOps(tab: TabMeta, rect: Rect, cells: TabData, change: (style: Style) => Style | undefined): Op[] {
	if (!coversWholeSheet(rect)) return styleOps(tab.id, rect, cells, change);
	const sheet = tidyStyle(change({ ...(tab.style ?? {}) }));
	const ops: Op[] = [];
	if (JSON.stringify(sheet) !== JSON.stringify(tidyStyle(tab.style))) ops.push({ k: "tabMeta", id: tab.id, patch: { style: sheet } });
	for (const [id, cell] of cells) {
		if (!cell.s) continue;
		const next = withoutSheetStyle(tidyStyle(change({ ...cell.s })), sheet);
		if (JSON.stringify(next) === JSON.stringify(tidyStyle(cell.s))) continue;
		ops.push({ k: "set", tab: tab.id, r: cellRow(id), c: cellCol(id), p: { s: next } });
	}
	return ops;
}

export function formatOps(tab: string, rect: Rect, patch: CellPatch): Op[] {
	const ops: Op[] = [];
	for (let r = rect.r1; r <= rect.r2; r += 1) for (let c = rect.c1; c <= rect.c2; c += 1) ops.push({ k: "set", tab, r, c, p: patch });
	return ops;
}

const cellValuePatch = (cell: Cell | undefined, dr: number, dc: number): CellPatch => ({
	i: cell?.i === undefined ? null : shiftFormula(cell.i, dr, dc),
	n: cell?.n ?? null,
	d: cell?.d ?? null,
	s: cell?.s ?? null,
	link: cell?.link ?? null,
	src: null,
	note: cell?.note ?? null,
	image: cell?.image ?? null,
});

/** Copies the cells of `from` over `to`, repeating them as a pattern and moving relative references. */
export function fillOps(tab: string, from: Rect, to: Rect, cells: TabData): Op[] {
	const ops: Op[] = [];
	const height = from.r2 - from.r1 + 1;
	const width = from.c2 - from.c1 + 1;
	for (let r = to.r1; r <= to.r2; r += 1) {
		for (let c = to.c1; c <= to.c2; c += 1) {
			if (inRect(from, r, c)) continue;
			const sr = from.r1 + (((r - from.r1) % height) + height) % height;
			const sc = from.c1 + (((c - from.c1) % width) + width) % width;
			ops.push({ k: "set", tab, r, c, p: cellValuePatch(cells.get(cellId(sr, sc)), r - sr, c - sc), prev: cells.get(cellId(r, c))?.i ?? null });
		}
	}
	return ops;
}

/** Pastes cells copied from `origin` to a corner, moving relative references like a copy does. */
export function pasteCellsOps(tab: string, origin: { r: number; c: number; grid: (Cell | undefined)[][] }, target: { r: number; c: number }, cells: TabData): Op[] {
	const ops: Op[] = [];
	origin.grid.forEach((row, i) => row.forEach((cell, j) => {
		const r = target.r + i;
		const c = target.c + j;
		if (r >= MAX_ROWS || c >= MAX_COLS) return;
		ops.push({ k: "set", tab, r, c, p: cellValuePatch(cell, r - (origin.r + i), c - (origin.c + j)), prev: cells.get(cellId(r, c))?.i ?? null });
	}));
	return ops;
}

/** Pastes text from outside (tab-separated rows) as typed input. */
export function pasteTextOps(tab: string, target: { r: number; c: number }, rows: string[][], cells: TabData): Op[] {
	const ops: Op[] = [];
	rows.forEach((row, i) => row.forEach((text, j) => {
		const r = target.r + i;
		const c = target.c + j;
		if (r >= MAX_ROWS || c >= MAX_COLS) return;
		ops.push(typeOp(tab, r, c, text, cells.get(cellId(r, c))));
	}));
	return ops;
}

/** Sorts whole rows of a range by one column; the cells keep their formats and formulas follow their row. */
export function sortOps(tab: string, rect: Rect, by: number, descending: boolean, cells: TabData, calc: Calc, header: boolean, keepSources = false): Op[] {
	const first = header ? rect.r1 + 1 : rect.r1;
	if (first >= rect.r2) return [];
	const rows: { from: number; key: ReturnType<Calc["get"]> }[] = [];
	for (let r = first; r <= rect.r2; r += 1) rows.push({ from: r, key: calc.get(tab, r, by) });
	const empty = (value: unknown) => value === null || value === "";
	rows.sort((a, b) => {
		if (empty(a.key) !== empty(b.key)) return empty(a.key) ? 1 : -1;
		if (isError(a.key) || isError(b.key)) return Number(isError(a.key)) - Number(isError(b.key));
		const order = compareValues(a.key, b.key);
		return (descending ? -order : order) || a.from - b.from;
	});
	const ops: Op[] = [];
	rows.forEach(({ from }, index) => {
		const to = first + index;
		if (from === to) return;
		for (let c = rect.c1; c <= rect.c2; c += 1) {
			const cell = cells.get(cellId(from, c));
			const p = cellValuePatch(cell, to - from, 0);
			if (keepSources) p.src = cell?.src ?? null;
			ops.push({ k: "set", tab, r: to, c, p, prev: cells.get(cellId(to, c))?.i ?? null });
		}
	});
	return ops;
}

/** Removes repeated rows (comparing the columns of the range), keeping the first of each. */
export function dedupeOps(tab: string, rect: Rect, cells: TabData, calc: Calc): Op[] {
	const seen = new Set<string>();
	const keep: number[] = [];
	for (let r = rect.r1; r <= rect.r2; r += 1) {
		const key = JSON.stringify(Array.from({ length: rect.c2 - rect.c1 + 1 }, (_, j) => String(calc.get(tab, r, rect.c1 + j) ?? "").toLowerCase()));
		if (!seen.has(key)) {
			seen.add(key);
			keep.push(r);
		}
	}
	const ops: Op[] = [];
	keep.forEach((from, index) => {
		const to = rect.r1 + index;
		if (from === to) return;
		for (let c = rect.c1; c <= rect.c2; c += 1) ops.push({ k: "set", tab, r: to, c, p: cellValuePatch(cells.get(cellId(from, c)), to - from, 0), prev: cells.get(cellId(to, c))?.i ?? null });
	});
	for (let r = rect.r1 + keep.length; r <= rect.r2; r += 1) {
		for (let c = rect.c1; c <= rect.c2; c += 1) {
			const cell = cells.get(cellId(r, c));
			if (cell?.i !== undefined || cell?.note !== undefined || cell?.image) ops.push({ k: "set", tab, r, c, p: { i: null, ...(cell.link && { link: null }), ...(cell.note && { note: null }), ...(cell.image && { image: null }) }, prev: cell.i ?? null });
		}
	}
	return ops;
}

export function columnLabel(c: number) {
	return colName(c);
}
