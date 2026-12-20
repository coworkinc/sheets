import { cellCol, cellId, cellRow, inRect } from "../engine/address";
import { rewriteFormula, type RangeNode, type RefNode } from "../engine/parser";
import { overlaps } from "./formatting";
import { axisLimit, rewriteNamedDefinitions, shiftArea } from "./workbook-features";
import type { ApplyResult, Cell, CellPatch, Op, State, TabMeta } from "./types";
import type { CellShift } from "./workbook-features-types";

function shiftRange(value: number, end: number, first: number, last: number, deleting: boolean): [number, number] | null {
	const count = last - first + 1;
	if (!deleting) return [value < first ? value : value + count, end < first ? end : end + count];
	const start = value < first ? value : value > last ? value - count : first;
	const finish = end < first ? end : end > last ? end - count : first - 1;
	return start <= finish ? [start, finish] : null;
}

export function applyCellShift(state: State, tab: TabMeta, op: CellShift, out: ApplyResult, toPatch: (cell: Cell) => CellPatch): string | null {
	const affected = shiftArea(op);
	if (tab.merges?.some((item) => overlaps(affected, item.rect))) return "Unmerge cells in the path of the shift before continuing.";
	const vertical = op.axis === "r";
	const first = vertical ? op.rect.r1 : op.rect.c1;
	const last = vertical ? op.rect.r2 : op.rect.c2;
	const limit = axisLimit(op.axis);
	const move = (r: number, c: number) => {
		if (!inRect(affected, r, c)) return { r, c };
		const along = vertical ? r : c;
		const range = shiftRange(along, along, first, last, op.deleting);
		return range ? { r: vertical ? range[0] : r, c: vertical ? c : range[0] } : null;
	};
	const tabCells = state.data.get(tab.id)!;
	if (!op.deleting) {
		for (const id of tabCells.keys()) {
			const next = move(cellRow(id), cellCol(id));
			if (next && (vertical ? next.r : next.c) >= limit) return "This would push data past the edge of the grid.";
		}
		if (tab.images?.some(({ at }) => {
			const next = move(at.r, at.c);
			return next && (vertical ? next.r : next.c) >= limit;
		})) return "This would push an image past the edge of the grid.";
		if (tab.drawings?.some(({ at }) => {
			const next = move(at.r, at.c);
			return next && (vertical ? next.r : next.c) >= limit;
		})) return "This would push a drawing past the edge of the grid.";
	}
	const tabName = tab.name.toLowerCase();
	const rewrite = (owner: string | undefined) => (node: RefNode | RangeNode): RefNode | RangeNode | null => {
		if ((node.sheet?.toLowerCase() ?? owner) !== tabName) return node;
		if (node.t === "ref") {
			const next = move(node.r, node.c);
			return !next || (vertical ? next.r : next.c) >= limit ? null : { ...node, ...next };
		}
		if (vertical ? node.kind === "col" : node.kind === "row") return node;
		const crossStart = vertical ? Math.min(node.c1, node.c2) : Math.min(node.r1, node.r2);
		const crossEnd = vertical ? Math.max(node.c1, node.c2) : Math.max(node.r1, node.r2);
		if (crossStart < (vertical ? affected.c1 : affected.r1) || crossEnd > (vertical ? affected.c2 : affected.r2)) return node;
		const a = vertical ? node.r1 : node.c1;
		const b = vertical ? node.r2 : node.c2;
		const range = shiftRange(Math.min(a, b), Math.max(a, b), first, last, op.deleting);
		if (!range || range[1] >= limit) return null;
		const [start, end] = a <= b ? range : [range[1], range[0]];
		return vertical ? { ...node, r1: start, r2: end } : { ...node, c1: start, c2: end };
	};
	const restore: Op[] = [];
	const updates: { tab: string; id: number; cell: Cell }[] = [];
	const relocated = new Map<number, Cell>();
	for (const sheet of state.doc.tabs) {
		const refs = rewrite(sheet.name.toLowerCase());
		for (const [id, cell] of state.data.get(sheet.id) ?? []) {
			const r = cellRow(id);
			const c = cellCol(id);
			const next = sheet.id === tab.id ? move(r, c) : { r, c };
			if (!next) {
				restore.push({ k: "set", tab: sheet.id, r, c, p: toPatch(cell) });
				continue;
			}
			const input = cell.i?.startsWith("=") ? rewriteFormula(cell.i, refs) : cell.i;
			if (input !== cell.i) {
				if (input!.length > 10_000) return "This shift would create a formula longer than the cell limit.";
				restore.push({ k: "set", tab: sheet.id, r, c, p: { i: cell.i } });
			}
			const updated = input === cell.i ? cell : { ...cell, i: input };
			if (sheet.id === tab.id) relocated.set(cellId(next.r, next.c), updated);
			else if (updated !== cell) updates.push({ tab: sheet.id, id, cell: updated });
		}
	}
	const names = Object.fromEntries(Object.entries(state.doc.names).map(([name, value]) => [name, rewriteFormula("=" + value, rewrite(tabName)).slice(1)]));
	if (Object.keys(names).some((key) => names[key] !== state.doc.names[key])) restore.push({ k: "names", names: state.doc.names });
	const functions = rewriteNamedDefinitions(state.doc.namedFunctions, rewrite(undefined));
	for (const { name, before, after } of functions) {
		if (after.formula.length > 4000) return "This shift would create a named function formula longer than the limit.";
		restore.push({ k: "namedFunction", name, definition: before });
	}
	const images = tab.images?.flatMap((image) => {
		const at = move(image.at.r, image.at.c);
		if (!at) {
			restore.push({ k: "floatingImage", tab: tab.id, id: image.id, image });
			return [];
		}
		return [{ ...image, at }];
	});
	const drawings = tab.drawings?.flatMap((drawing) => {
		const at = move(drawing.at.r, drawing.at.c);
		if (at) return [{ ...drawing, at }];
		restore.push({ k: "drawing", tab: tab.id, id: drawing.id, drawing });
		return [];
	});
	// The client queues 4,000 operations at a time. Keep the reverse shift and its repairs together.
	if (restore.length >= 4000 || JSON.stringify(restore).length > 1_500_000) return "Select fewer cells so the shift can be undone in one edit.";
	state.data.set(tab.id, relocated);
	for (const update of updates) state.data.get(update.tab)!.set(update.id, update.cell);
	state.doc.names = names;
	if (functions.length) state.doc.namedFunctions = { ...state.doc.namedFunctions, ...Object.fromEntries(functions.map(({ name, after }) => [name, after])) };
	if (images) tab.images = images;
	if (drawings) tab.drawings = drawings;
	out.inverse.push(...restore.reverse(), { ...op, deleting: !op.deleting });
	out.structural = true;
	out.reset = true;
	return null;
}
