import { cellId, inRect, MAX_COLS, rectArea, type Rect } from "../engine/address";
import { parseInput } from "../engine/input";
import { shiftFormula } from "../engine/parser";
import { styleOps } from "./edit";
import type { CellColour } from "./formatting-types";
import { cellsInRect, SheetsProblem } from "./ops";
import { newId } from "./state";
import type { CellPatch, Op, TabData, TabMeta, Validation } from "./types";

export function trimWhitespaceOps(tab: string, rect: Rect, cells: TabData): Op[] {
	const ops: Op[] = [];
	for (const [r, c, cell] of cellsInRect(cells, rect)) {
		const input = cell.i;
		if (!input) continue;
		const parsed = parseInput(input);
		if (typeof parsed.value !== "string") continue;
		const trimmed = parsed.value.replace(/\s+/g, " ").trim();
		if (trimmed === parsed.value) continue;
		const raw = parseInput(trimmed).value === trimmed ? trimmed : "'" + trimmed;
		ops.push({ k: "set", tab, r, c, p: { i: trimmed ? raw : null, ...(!trimmed && { link: null }) }, prev: input });
	}
	return ops;
}

export function splitTextOps(tab: TabMeta, rect: Rect, cells: TabData, delimiter: string, occupied: (r: number, c: number) => boolean): Op[] {
	if (!delimiter || rect.c1 !== rect.c2) throw new SheetsProblem("Select text in a single column.");
	const ops: Op[] = [];
	for (const [r, c, cell] of cellsInRect(cells, rect)) {
		if (!cell.i) continue;
		const { value } = parseInput(cell.i);
		if (typeof value !== "string" || !value.includes(delimiter)) continue;
		const parts = value.split(delimiter);
		if (c + parts.length > MAX_COLS) throw new SheetsProblem("There are too few columns to split this text.");
		parts.forEach((part, index) => {
			const column = c + index;
			if (tab.merges?.some(({ rect }) => inRect(rect, r, column))) throw new SheetsProblem("Unmerge cells in the destination before splitting text.");
			if (index > 0 && occupied(r, column)) throw new SheetsProblem("Clear the cells to the right of the selection before splitting text.");
			const literal = parseInput(part).value === part ? part : "'" + part;
			ops.push({ k: "set", tab: tab.id, r, c: column, p: { i: part ? literal : null, link: null }, prev: index ? null : cell.i ?? null });
		});
		if (ops.length > 4000) throw new SheetsProblem("Select a smaller range to split at once.");
	}
	return ops;
}

export function alternatingFillOps(tab: string, rect: Rect, cells: TabData, first: CellColour | undefined, second: CellColour): Op[] {
	if (rectArea(rect) > 4000) throw new SheetsProblem("Select 4,000 cells or fewer to apply alternating colors.");
	const ops: Op[] = [];
	for (let r = rect.r1; r <= rect.r2; r += 1) {
		const bg = (r - rect.r1) % 2 === 0 ? first : second;
		ops.push(...styleOps(tab, { ...rect, r1: r, r2: r }, cells, (style) => ({ ...style, bg })));
	}
	return ops;
}

export function randomizeRangeOps(tab: TabMeta, rect: Rect, cells: TabData): Op[] {
	if (rectArea(rect) > 4000) throw new SheetsProblem("Select 4,000 cells or fewer to randomize.");
	if (tab.merges?.some(({ rect: merge }) => merge.r1 <= rect.r2 && merge.r2 >= rect.r1 && merge.c1 <= rect.c2 && merge.c2 >= rect.c1)) throw new SheetsProblem("Unmerge the selected cells before randomizing rows.");
	const rows = Array.from({ length: rect.r2 - rect.r1 + 1 }, (_, index) => rect.r1 + index);
	for (let index = rows.length - 1; index > 0; index -= 1) {
		const other = Math.floor(Math.random() * (index + 1));
		[rows[index], rows[other]] = [rows[other], rows[index]];
	}
	const ops: Op[] = [];
	rows.forEach((source, index) => {
		const r = rect.r1 + index;
		if (r === source) return;
		for (let c = rect.c1; c <= rect.c2; c += 1) {
			const cell = cells.get(cellId(source, c));
			const target = cells.get(cellId(r, c));
			if (!cell && !target) continue;
			const p: CellPatch = { i: cell?.i === undefined ? null : shiftFormula(cell.i, r - source, 0), n: cell?.n ?? null, d: cell?.d ?? null, s: cell?.s ?? null, link: cell?.link ?? null, src: cell?.src ?? null, note: cell?.note ?? null, image: cell?.image ?? null };
			ops.push({ k: "set", tab: tab.id, r, c, p, prev: target?.i ?? null });
		}
	});
	return ops;
}

export function checkboxOps(tab: TabMeta, rect: Rect): Op[] {
	const valid = pasteRangeRules<Validation>([{ id: "", kind: "check", rect }], tab.valid ?? [], rect, rect);
	return [{ k: "tabMeta", id: tab.id, patch: { valid } }];
}

export function clearNoteOps(tab: string, rect: Rect, cells: TabData): Op[] {
	return cellsInRect(cells, rect).flatMap(([r, c, cell]) => cell.note ? [{ k: "set" as const, tab, r, c, p: { note: null } }] : []);
}

export function cutContentOps(tab: string, rect: Rect, cells: TabData): Op[] {
	return cellsInRect(cells, rect).flatMap(([r, c, cell]) => cell.i !== undefined || cell.note !== undefined || cell.image ? [{
		k: "set" as const, tab, r, c, p: { i: null, ...(cell.link && { link: null }), ...(cell.note && { note: null }), ...(cell.image && { image: null }) }, prev: cell.i ?? null,
	}] : []);
}

function intersection(a: Rect, b: Rect): Rect | null {
	const rect = { r1: Math.max(a.r1, b.r1), r2: Math.min(a.r2, b.r2), c1: Math.max(a.c1, b.c1), c2: Math.min(a.c2, b.c2) };
	return rect.r1 <= rect.r2 && rect.c1 <= rect.c2 ? rect : null;
}

function outsideRectangle(area: Rect, inside: Rect): Rect[] {
	return [
		{ ...area, r2: inside.r1 - 1 },
		{ ...area, r1: inside.r2 + 1 },
		{ r1: inside.r1, r2: inside.r2, c1: area.c1, c2: inside.c1 - 1 },
		{ r1: inside.r1, r2: inside.r2, c1: inside.c2 + 1, c2: area.c2 },
	].filter(({ r1, r2, c1, c2 }) => r1 <= r2 && c1 <= c2);
}

export function pasteRangeRules<T extends { id: string; rect: Rect }>(original: T[], destination: T[], from: Rect, to: Rect): T[] {
	const dr = to.r1 - from.r1;
	const dc = to.c1 - from.c1;
	const remaining = destination.flatMap((item) => {
		const inside = intersection(item.rect, to);
		if (!inside) return [item];
		return outsideRectangle(item.rect, inside).map((rect, index) => ({ ...item, id: index ? newId("rule") : item.id, rect }));
	});
	const pasted = original.flatMap((item) => {
		const part = intersection(item.rect, from);
		return part ? [{ ...item, id: newId("rule"), rect: { r1: part.r1 + dr, r2: part.r2 + dr, c1: part.c1 + dc, c2: part.c2 + dc } }] : [];
	});
	if (remaining.length + pasted.length > 100) throw new SheetsProblem("This paste would exceed the limit of 100 rules per sheet.");
	return [...remaining, ...pasted];
}
