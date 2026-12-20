import { cellCol, cellId, cellRow, inRect, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import { rewriteFormula, type RangeNode, type RefNode } from "../engine/parser";
import { applyCellShift } from "./cell-shift";
import { DRAWING_LIMIT, drawingIssue } from "./drawings";
import { namedFunctionEqual } from "./function-import";
import type { ApplyResult, Cell, CellPatch, Conflict, Doc, Op, State, TabData, TabMeta, TabPatch } from "./types";
import { axisLimit, groupKey, MAX_FLOATING_IMAGES, MAX_GROUPS, MAX_NAMED_FUNCTIONS, namedFunctionIssue, replaceById, rewriteNamedDefinitions } from "./workbook-features";

export class SheetsProblem extends Error {
	constructor(message: string, readonly status = 400) {
		super(message);
	}
}

export const emptyState = (): State => ({ doc: { tabs: [], names: {} }, data: new Map() });

export function cloneCell(cell: Cell | undefined): Cell | undefined {
	return cell ? { ...cell, ...(cell.s ? { s: { ...cell.s } } : {}), ...(cell.src ? { src: { ...cell.src } } : {}) } : undefined;
}

export const isEmptyCell = (cell: Cell) => cell.i === undefined && cell.n === undefined && cell.d === undefined && cell.s === undefined && cell.src === undefined && cell.link === undefined && cell.note === undefined && cell.image === undefined;

/** Cell patch semantics: a key with a value replaces, a key with null removes, a missing key keeps. */
export function patchCell(cell: Cell | undefined, patch: CellPatch): Cell | undefined {
	const next: Cell = { ...(cell ?? {}) };
	for (const key of Object.keys(patch) as (keyof CellPatch)[]) {
		const value = patch[key];
		if (value === null || value === undefined || (key === "i" && value === "")) delete next[key];
		else (next as Record<string, unknown>)[key] = value;
	}
	return isEmptyCell(next) ? undefined : next;
}

/** The patch that returns `after` to what `before` was, for the keys the patch touched. */
function reversePatch(before: Cell | undefined, patch: CellPatch): CellPatch {
	const out: CellPatch = {};
	for (const key of Object.keys(patch) as (keyof CellPatch)[]) (out as Record<string, unknown>)[key] = before?.[key] ?? null;
	return out;
}

const rectOf = (rect: Rect): Rect => ({ ...rect });

/** Moves a range for an insert, or shrinks it for a delete. Null when nothing of it is left. */
export function adjustRange(low: number, high: number, at: number, n: number, deleting: boolean): [number, number] | null {
	if (!deleting) return [low >= at ? low + n : low, high >= at ? high + n : high];
	const first = low < at ? low : low >= at + n ? low - n : at;
	const last = high < at ? high : high >= at + n ? high - n : at - 1;
	return last < first ? null : [first, last];
}

function mergesOverlap(list: { rect: Rect }[]) {
	for (let i = 0; i < list.length; i += 1) {
		for (let j = i + 1; j < list.length; j += 1) {
			const a = list[i].rect;
			const b = list[j].rect;
			if (a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2) return true;
		}
	}
	return false;
}

function adjustRect(rect: Rect, axis: "r" | "c", at: number, n: number, deleting: boolean): Rect | null {
	const moved = axis === "r" ? adjustRange(rect.r1, rect.r2, at, n, deleting) : adjustRange(rect.c1, rect.c2, at, n, deleting);
	if (!moved) return null;
	return axis === "r" ? { ...rect, r1: moved[0], r2: moved[1] } : { ...rect, c1: moved[0], c2: moved[1] };
}

export function tabById(doc: Doc, id: string) {
	return doc.tabs.find((tab) => tab.id === id);
}
const tabByName = (doc: Doc, name: string) => doc.tabs.find((tab) => tab.name.toLowerCase() === name.toLowerCase());

/** Rewrites every formula of the workbook for rows or columns that moved. */
function rewriteForStructure(state: State, target: TabMeta, axis: "r" | "c", at: number, n: number, deleting: boolean, restore: Op[]) {
	const fix = (owner: TabMeta) => (node: RefNode | RangeNode): RefNode | RangeNode | null => {
		const points = node.sheet === undefined ? owner : tabByName(state.doc, node.sheet);
		if (points?.id !== target.id) return node;
		if (node.t === "ref") {
			const value = axis === "r" ? node.r : node.c;
			if (deleting && value >= at && value < at + n) return null;
			const moved = adjustRange(value, value, at, n, deleting)!;
			return axis === "r" ? { ...node, r: moved[0] } : { ...node, c: moved[0] };
		}
		if (node.kind === "col" && axis === "r") return node;
		if (node.kind === "row" && axis === "c") return node;
		const moved = axis === "r" ? adjustRange(node.r1, node.r2, at, n, deleting) : adjustRange(node.c1, node.c2, at, n, deleting);
		if (!moved) return null;
		return axis === "r" ? { ...node, r1: moved[0], r2: moved[1] } : { ...node, c1: moved[0], c2: moved[1] };
	};
	for (const tab of state.doc.tabs) {
		const cells = state.data.get(tab.id);
		if (!cells) continue;
		const change = fix(tab);
		for (const [id, cell] of cells) {
			if (!cell.i?.startsWith("=")) continue;
			const text = rewriteFormula(cell.i, change);
			if (text !== cell.i) {
				restore.push({ k: "set", tab: tab.id, r: cellRow(id), c: cellCol(id), p: { i: cell.i } });
				cells.set(id, { ...cell, i: text });
			}
		}
	}
	for (const [name, text] of Object.entries(state.doc.names)) {
		const next = rewriteFormula("=" + text, fix(target)).slice(1);
		if (next !== text) state.doc.names[name] = next;
	}
	for (const { name, before, after } of rewriteNamedDefinitions(state.doc.namedFunctions, fix(target))) {
		restore.push({ k: "namedFunction", name, definition: before });
		state.doc.namedFunctions = { ...state.doc.namedFunctions, [name]: after };
	}
}

function applyStructure(state: State, op: Extract<Op, { k: "ins" | "del" }>, inverse: Op[]) {
	const tab = tabById(state.doc, op.tab);
	const cells = state.data.get(op.tab);
	if (!tab || !cells) throw new SheetsProblem("This tab no longer exists.", 409);
	if (!Number.isInteger(op.at) || !Number.isInteger(op.n) || op.at < 0 || op.n < 1 || op.n > 1000) throw new SheetsProblem("Invalid range.");
	const limit = op.axis === "r" ? MAX_ROWS : MAX_COLS;
	if (op.at >= limit) throw new SheetsProblem("Invalid range.");
	const deleting = op.k === "del";
	const copy = <T extends { rect: Rect }>(list: T[] | undefined) => (list ? list.map((item) => ({ ...item, rect: rectOf(item.rect) })) : null);
	const before = { names: { ...state.doc.names }, colW: tab.colW ? { ...tab.colW } : null, frozenR: tab.frozenR ?? null, frozenC: tab.frozenC ?? null, valid: copy(tab.valid), cond: copy(tab.cond), merges: copy(tab.merges), locks: copy(tab.locks), charts: copy(tab.charts) };
	const beforeGroups = tab[groupKey(op.axis)];
	const beforeImages = tab.images;
	const beforeDrawings = tab.drawings;
	const restore: Op[] = [];
	const removed: Op[] = [];
	if (!deleting) {
		let max = 0;
		for (const id of cells.keys()) max = Math.max(max, op.axis === "r" ? cellRow(id) : cellCol(id));
		if (cells.size && max >= op.at && max + op.n >= limit) throw new SheetsProblem("This would push data past the edge of the grid.");
	}
	if (deleting) {
		for (const [id, cell] of cells) {
			const value = op.axis === "r" ? cellRow(id) : cellCol(id);
			if (value >= op.at && value < op.at + op.n) removed.push({ k: "set", tab: op.tab, r: cellRow(id), c: cellCol(id), p: cellToPatch(cell) });
		}
	}
	// Formulas are rewritten while cells are still where they were, so the restore steps use the old positions.
	rewriteForStructure(state, tab, op.axis, op.at, op.n, deleting, restore);
	const moved: TabData = new Map();
	for (const [id, cell] of cells) {
		const row = cellRow(id);
		const col = cellCol(id);
		const value = op.axis === "r" ? row : col;
		if (deleting && value >= op.at && value < op.at + op.n) continue;
		const next = !deleting && value >= op.at ? value + op.n : deleting && value >= op.at + op.n ? value - op.n : value;
		moved.set(op.axis === "r" ? cellId(next, col) : cellId(row, next), cell);
	}
	cells.clear();
	for (const [id, cell] of moved) cells.set(id, cell);
	const shiftedBy = (value: number) => (!deleting && value >= op.at ? value + op.n : deleting && value >= op.at + op.n ? value - op.n : value);
	if (op.axis === "c" && tab.colW) {
		const widths: Record<string, number> = {};
		for (const [key, width] of Object.entries(tab.colW)) {
			const col = Number(key);
			if (deleting && col >= op.at && col < op.at + op.n) continue;
			widths[String(shiftedBy(col))] = width;
		}
		tab.colW = widths;
	}
	if (op.axis === "r" && tab.frozenR !== undefined) tab.frozenR = Math.max(0, deleting ? tab.frozenR - Math.max(0, Math.min(op.n, tab.frozenR - op.at)) : tab.frozenR > op.at ? tab.frozenR + op.n : tab.frozenR);
	if (op.axis === "c" && tab.frozenC !== undefined) tab.frozenC = Math.max(0, deleting ? tab.frozenC - Math.max(0, Math.min(op.n, tab.frozenC - op.at)) : tab.frozenC > op.at ? tab.frozenC + op.n : tab.frozenC);
	for (const list of [tab.valid, tab.cond, tab.merges, tab.locks, tab.charts]) {
		if (!list) continue;
		for (let index = list.length - 1; index >= 0; index -= 1) {
			const rect = adjustRect(list[index].rect, op.axis, op.at, op.n, deleting);
			if (rect) list[index] = { ...list[index], rect } as never;
			else list.splice(index, 1);
		}
	}
	const patch: TabPatch = { colW: before.colW, frozenR: before.frozenR, frozenC: before.frozenC, valid: before.valid, cond: before.cond, merges: before.merges, locks: before.locks, charts: before.charts };
	if (beforeGroups) {
		patch[groupKey(op.axis)] = beforeGroups;
		tab[groupKey(op.axis)] = beforeGroups.flatMap((group) => {
			const range = adjustRange(group.start, group.end, op.at, op.n, deleting);
			if (!range || range[0] >= limit) return [];
			return [{ ...group, start: range[0], end: Math.min(limit - 1, range[1]) }];
		});
	}
	if (beforeImages) {
		patch.images = beforeImages;
		tab.images = beforeImages.flatMap((image) => {
			const value = image.at[op.axis];
			if (deleting && value >= op.at && value < op.at + op.n) return [];
			const next = shiftedBy(value);
			return next >= limit ? [] : [{ ...image, at: { ...image.at, [op.axis]: next } }];
		});
	}
	if (beforeDrawings) {
		patch.drawings = beforeDrawings;
		tab.drawings = beforeDrawings.flatMap((drawing) => {
			const value = drawing.at[op.axis];
			if (deleting && value >= op.at && value < op.at + op.n) return [];
			const next = shiftedBy(value);
			return next >= limit ? [] : [{ ...drawing, at: { ...drawing.at, [op.axis]: next } }];
		});
	}
	inverse.push({ k: "names", names: before.names }, { k: "tabMeta", id: op.tab, patch }, ...restore.reverse(), ...removed.reverse(), { k: deleting ? "ins" : "del", tab: op.tab, axis: op.axis, at: op.at, n: op.n });
}

function cellToPatch(cell: Cell): CellPatch {
	return { i: cell.i ?? null, n: cell.n ?? null, d: cell.d ?? null, s: cell.s ?? null, src: cell.src ?? null, link: cell.link ?? null, ...(cell.note !== undefined && { note: cell.note }), ...(cell.image && { image: cell.image }) };
}

function renameSheetInFormulas(state: State, id: string, from: string, to: string) {
	const change = (node: RefNode | RangeNode) => (node.sheet !== undefined && node.sheet.toLowerCase() === from.toLowerCase() ? { ...node, sheet: to } : node);
	for (const tab of state.doc.tabs) {
		for (const [key, cell] of state.data.get(tab.id) ?? []) {
			if (cell.i?.startsWith("=")) {
				const text = rewriteFormula(cell.i, change);
				if (text !== cell.i) state.data.get(tab.id)!.set(key, { ...cell, i: text });
			}
		}
	}
	for (const [name, text] of Object.entries(state.doc.names)) state.doc.names[name] = rewriteFormula("=" + text, change).slice(1);
	for (const { name, after } of rewriteNamedDefinitions(state.doc.namedFunctions, change)) state.doc.namedFunctions = { ...state.doc.namedFunctions, [name]: after };
	void id;
}

const TAB_NAME = /^[^\\/?*[\]:']{1,31}$/;

export function validTabName(doc: Doc, name: string, own?: string) {
	return TAB_NAME.test(name) && !doc.tabs.some((tab) => tab.id !== own && tab.name.toLowerCase() === name.toLowerCase());
}

/** Applies one operation. Returns false when it is a conflict (a `set` whose `prev` no longer matches). */
function applyOne(state: State, op: Op, out: ApplyResult, options: { checkPrev: boolean }) {
	switch (op.k) {
		case "set": {
			const cells = state.data.get(op.tab);
			if (!cells) throw new SheetsProblem("This tab no longer exists.", 409);
			if (!Number.isInteger(op.r) || !Number.isInteger(op.c) || op.r < 0 || op.c < 0 || op.r >= MAX_ROWS || op.c >= MAX_COLS) throw new SheetsProblem("A cell is outside the grid.");
			if (typeof op.p.i === "string" && op.p.i.length > 10_000) throw new SheetsProblem("A cell holds too much text.", 413);
			const id = cellId(op.r, op.c);
			const before = cells.get(id);
			if (options.checkPrev && op.prev !== undefined && (before?.i ?? null) !== op.prev && (before?.i ?? null) !== (op.p.i ?? null)) {
				out.conflicts.push({ tab: op.tab, r: op.r, c: op.c, theirs: cloneCell(before) ?? null });
				return false;
			}
			const next = patchCell(before, op.p);
			if (next) cells.set(id, next);
			else cells.delete(id);
			out.inverse.push({ k: "set", tab: op.tab, r: op.r, c: op.c, p: reversePatch(before, op.p) });
			out.changed.push([op.tab, op.r, op.c]);
			return true;
		}
		case "ins":
		case "del":
			applyStructure(state, op, out.inverse);
			out.structural = true;
			out.reset = true;
			return true;
		case "shift": {
			const tab = tabById(state.doc, op.tab);
			if (!tab || !state.data.has(tab.id)) throw new SheetsProblem("This tab no longer exists.", 409);
			const problem = applyCellShift(state, tab, op, out, cellToPatch);
			if (problem) throw new SheetsProblem(problem);
			return true;
		}
		case "axisGroup": {
			const tab = tabById(state.doc, op.tab);
			if (!tab) throw new SheetsProblem("This tab no longer exists.", 409);
			const key = groupKey(op.axis);
			const list = tab[key] ?? [];
			const before = list.find((item) => item.id === op.id) ?? null;
			if (!op.group && !before) return false;
			if (op.group && (op.group.id !== op.id || op.group.start < 0 || op.group.end < op.group.start || op.group.end >= axisLimit(op.axis))) throw new SheetsProblem("Select a valid group range.");
			const next = replaceById(list, op.id, op.group);
			if (next.length > MAX_GROUPS) throw new SheetsProblem("This sheet has reached its group limit.");
			tab[key] = next;
			out.inverse.push({ ...op, group: before });
			return true;
		}
		case "floatingImage": {
			const tab = tabById(state.doc, op.tab);
			if (!tab) throw new SheetsProblem("This tab no longer exists.", 409);
			const list = tab.images ?? [];
			const before = list.find((image) => image.id === op.id) ?? null;
			if (!op.image && !before) return false;
			if (op.image && op.image.id !== op.id) throw new SheetsProblem("Invalid image ID.");
			const next = replaceById(list, op.id, op.image);
			const rest = state.doc.tabs.reduce((total, sheet) => total + (sheet === tab ? 0 : sheet.images?.length ?? 0), 0);
			if (rest + next.length > MAX_FLOATING_IMAGES) throw new SheetsProblem("This workbook has reached its floating image limit.");
			tab.images = next;
			out.inverse.push({ ...op, image: before });
			return true;
		}
		case "drawing": {
			const tab = tabById(state.doc, op.tab);
			if (!tab) throw new SheetsProblem("This tab no longer exists.", 409);
			const drawings = tab.drawings ?? [];
			const previous = drawings.find((drawing) => drawing.id === op.id) ?? null;
			if (!previous && !op.drawing) return false;
			if (op.drawing) {
				const issue = drawingIssue(op.drawing);
				if (issue) throw new SheetsProblem(issue);
				if (op.drawing.id !== op.id) throw new SheetsProblem("Invalid drawing ID.");
			}
			const next = replaceById(drawings, op.id, op.drawing);
			const others = state.doc.tabs.reduce((total, sheet) => total + (sheet === tab ? 0 : sheet.drawings?.length ?? 0), 0);
			if (others + next.length > DRAWING_LIMIT) throw new SheetsProblem("This workbook has reached its drawing limit.");
			tab.drawings = next;
			out.inverse.push({ ...op, drawing: previous });
			return true;
		}
		case "importFunctions": {
			const existing = state.doc.namedFunctions ?? {};
			const next = { ...existing };
			const seen = new Set<string>();
			for (const { name, definition, previous } of op.entries) {
				const issue = namedFunctionIssue(name, definition);
				if (issue) throw new SheetsProblem(issue);
				if (seen.has(name)) throw new SheetsProblem("The import contains the same function more than once.");
				seen.add(name);
				const current = Object.hasOwn(existing, name) ? existing[name] : null;
				if (!namedFunctionEqual(current, previous)) throw new SheetsProblem("A named function changed. Review the import again.", 409);
				next[name] = definition;
			}
			if (Object.keys(next).length > MAX_NAMED_FUNCTIONS) throw new SheetsProblem("This workbook has reached its named function limit.");
			if (!seen.size) return false;
			state.doc.namedFunctions = next;
			out.inverse.push(...op.entries.map(({ name, previous }): Op => ({ k: "namedFunction", name, definition: previous })));
			out.reset = true;
			return true;
		}
		case "namedFunction": {
			const definitions = state.doc.namedFunctions ?? {};
			const before = Object.hasOwn(definitions, op.name) ? definitions[op.name] : null;
			if (!before && !op.definition) return false;
			if (op.definition) {
				const issue = namedFunctionIssue(op.name, op.definition);
				if (issue) throw new SheetsProblem(issue);
				if (!before && Object.keys(definitions).length >= MAX_NAMED_FUNCTIONS) throw new SheetsProblem("This workbook has reached its named function limit.");
			}
			const next = { ...definitions };
			if (op.definition) next[op.name] = op.definition;
			else delete next[op.name];
			state.doc.namedFunctions = next;
			out.inverse.push({ ...op, definition: before });
			out.reset = true;
			return true;
		}
		case "tabAdd": {
			if (tabById(state.doc, op.meta.id) || !validTabName(state.doc, op.meta.name)) throw new SheetsProblem("A tab with this name already exists.", 409);
			if (state.doc.tabs.length >= 50) throw new SheetsProblem("A sheet can have 50 tabs.");
			const index = Math.max(0, Math.min(op.index, state.doc.tabs.length));
			state.doc.tabs.splice(index, 0, { ...op.meta });
			state.data.set(op.meta.id, new Map());
			out.inverse.push({ k: "tabDel", id: op.meta.id });
			out.reset = true;
			return true;
		}
		case "tabDel": {
			const index = state.doc.tabs.findIndex((tab) => tab.id === op.id);
			if (index < 0) throw new SheetsProblem("This tab no longer exists.", 409);
			if (state.doc.tabs.length === 1) throw new SheetsProblem("A sheet needs at least one tab.");
			const meta = state.doc.tabs[index];
			const cells = state.data.get(op.id) ?? new Map();
			const restore: Op[] = [...cells].map(([id, cell]) => ({ k: "set", tab: op.id, r: cellRow(id), c: cellCol(id), p: cellToPatch(cell) }));
			state.doc.tabs.splice(index, 1);
			state.data.delete(op.id);
			out.inverse.push({ k: "tabAdd", meta, index }, ...restore);
			out.reset = true;
			return true;
		}
		case "tabMeta": {
			const tab = tabById(state.doc, op.id);
			if (!tab) throw new SheetsProblem("This tab no longer exists.", 409);
			const undo: TabPatch = {};
			for (const key of Object.keys(op.patch) as (keyof TabPatch)[]) {
				(undo as Record<string, unknown>)[key] = (tab as Record<string, unknown>)[key] ?? null;
				const value = op.patch[key];
				if (key === "name") {
					if (typeof value !== "string" || !validTabName(state.doc, value, tab.id)) throw new SheetsProblem("Choose a different tab name.", 409);
					renameSheetInFormulas(state, tab.id, tab.name, value);
					tab.name = value;
					out.reset = true;
				} else if (key === "merges" && Array.isArray(value) && mergesOverlap(value as { rect: Rect }[])) throw new SheetsProblem("Merged ranges cannot overlap.", 409);
				else if (value === null || value === undefined) delete (tab as Record<string, unknown>)[key];
				else (tab as Record<string, unknown>)[key] = value;
			}
			out.inverse.push({ k: "tabMeta", id: op.id, patch: undo });
			return true;
		}
		case "tabMove": {
			const from = state.doc.tabs.findIndex((tab) => tab.id === op.id);
			if (from < 0) throw new SheetsProblem("This tab no longer exists.", 409);
			const [meta] = state.doc.tabs.splice(from, 1);
			state.doc.tabs.splice(Math.max(0, Math.min(op.index, state.doc.tabs.length)), 0, meta);
			out.inverse.push({ k: "tabMove", id: op.id, index: from });
			return true;
		}
		case "names": {
			out.inverse.push({ k: "names", names: { ...state.doc.names } });
			state.doc.names = { ...op.names };
			out.reset = true;
			return true;
		}
		case "currency": {
			out.inverse.push({ k: "currency", code: state.doc.currency ?? "USD" });
			state.doc.currency = op.code;
			out.reset = true;
			return true;
		}
	}
}

/**
 * Applies operations to the state. With `checkPrev` (the server) a `set` that expected other text than what is
 * stored is skipped and reported as a conflict instead. Throws SheetsProblem for an invalid operation; the
 * state may then be partly changed, so callers apply to a copy or discard it.
 */
export function applyOps(state: State, ops: Op[], options: { checkPrev?: boolean } = {}): ApplyResult {
	const out: ApplyResult = { applied: [], inverse: [], conflicts: [], structural: false, changed: [], reset: false };
	for (const op of ops) if (applyOne(state, op, out, { checkPrev: !!options.checkPrev })) out.applied.push(op);
	out.inverse.reverse();
	if (out.reset) out.changed = [];
	return out;
}

/** Whether a batch can be applied against a revision other than the one it was written for. */
/** Rows and columns moving makes older positions wrong, so such batches need the latest revision. */
export const isStructural = (ops: Op[]) => ops.some((op) => op.k === "ins" || op.k === "del" || op.k === "shift");

export function usedExtent(cells: TabData | undefined) {
	let rows = 0;
	let cols = 0;
	if (cells) {
		for (const id of cells.keys()) {
			rows = Math.max(rows, cellRow(id) + 1);
			cols = Math.max(cols, cellCol(id) + 1);
		}
	}
	return { rows, cols };
}

export function cellsInRect(cells: TabData, rect: Rect) {
	const out: [number, number, Cell][] = [];
	for (const [id, cell] of cells) {
		const row = cellRow(id);
		const col = cellCol(id);
		if (inRect(rect, row, col)) out.push([row, col, cell]);
	}
	return out;
}
