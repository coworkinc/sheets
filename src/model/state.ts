import { cellCol, cellId, cellRow } from "../engine/address";
import { Calc, type Host } from "../engine/calc";
import { emptyState, usedExtent } from "./ops";
import type { Cell, Doc, State, TabMeta } from "./types";
import type { NamedFunction } from "./workbook-features-types";

/** What a client receives: the whole workbook, cells as `[row, col, cell]` lists per tab. */
export type Snapshot = { doc: Doc; tabs: Record<string, [number, number, Cell][]> };

export function toSnapshot(state: State): Snapshot {
	const tabs: Snapshot["tabs"] = {};
	for (const meta of state.doc.tabs) tabs[meta.id] = [...(state.data.get(meta.id) ?? [])].map(([id, cell]) => [cellRow(id), cellCol(id), cell]);
	return { doc: state.doc, tabs };
}

export function fromSnapshot(snapshot: Snapshot): State {
	const state = emptyState();
	state.doc = { ...snapshot.doc, tabs: snapshot.doc.tabs.map((tab) => ({ ...tab })), names: { ...snapshot.doc.names } };
	for (const meta of state.doc.tabs) {
		const cells = new Map<number, Cell>();
		for (const [row, col, cell] of snapshot.tabs[meta.id] ?? []) cells.set(cellId(row, col), cell);
		state.data.set(meta.id, cells);
	}
	return state;
}

/** Connects the engine to a state. Call `refresh` after rows or columns move. */
const ARRAY_FUNCTIONS = /\b(FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|TRANSPOSE|HSTACK|VSTACK|PIVOT|TEXTSPLIT|MAKEARRAY)\s*\(/i;
/** Formulas that can fill more than their own cell. */
export function isArrayFormula(text: string | undefined, functions?: Record<string, NamedFunction>) {
	if (!text?.startsWith("=")) return false;
	if (ARRAY_FUNCTIONS.test(text)) return true;
	return !!functions && Array.from(text.matchAll(/\b([A-Z_][A-Z0-9_]*)\s*\(/gi)).some((match) => Object.hasOwn(functions, match[1].toUpperCase()));
}

export class StateHost implements Host {
	private extents = new Map<string, { rows: number; cols: number }>();
	constructor(public state: State) {}

	tabId(name: string) {
		const wanted = name.toLowerCase();
		return this.state.doc.tabs.find((tab) => tab.name.toLowerCase() === wanted)?.id;
	}
	input(tab: string, row: number, col: number) {
		return this.state.data.get(tab)?.get(cellId(row, col))?.i;
	}
	names() {
		return this.state.doc.names;
	}
	namedFunction(name: string) {
		const functions = this.state.doc.namedFunctions;
		return functions && Object.hasOwn(functions, name) ? functions[name] : undefined;
	}
	hasImage(tab: string, row: number, col: number) {
		return !!this.state.data.get(tab)?.get(cellId(row, col))?.image;
	}
	extent(tab: string) {
		let extent = this.extents.get(tab);
		if (!extent) this.extents.set(tab, (extent = usedExtent(this.state.data.get(tab))));
		return extent;
	}
	grow(tab: string, row: number, col: number) {
		const extent = this.extent(tab);
		extent.rows = Math.max(extent.rows, row + 1);
		extent.cols = Math.max(extent.cols, col + 1);
	}
	refresh() {
		this.extents.clear();
		this.arrays.clear();
	}
	private arrays = new Map<string, Set<number>>();
	arrayCells(tab: string): [number, number][] {
		let found = this.arrays.get(tab);
		if (!found) {
			found = new Set();
			for (const [id, cell] of this.state.data.get(tab) ?? []) if (isArrayFormula(cell.i, this.state.doc.namedFunctions)) found.add(id);
			this.arrays.set(tab, found);
		}
		return [...found].map((id) => [cellRow(id), cellCol(id)]);
	}
	touched(tab: string, row: number, col: number) {
		const found = this.arrays.get(tab);
		const id = cellId(row, col);
		const yes = isArrayFormula(this.state.data.get(tab)?.get(id)?.i, this.state.doc.namedFunctions);
		if (found) yes ? found.add(id) : found.delete(id);
		return yes;
	}
}

export function createEngine(state: State) {
	const host = new StateHost(state);
	return { host, calc: new Calc(host) };
}

let counter = 0;
export function newId(prefix = "") {
	counter += 1;
	return prefix + crypto.randomUUID().replace(/-/g, "").slice(0, 16) + counter.toString(36);
}

export function newTab(name: string): TabMeta {
	return { id: newId("t"), name };
}

/** A fresh workbook state with one empty tab. */
export function blankState(): State {
	const state = emptyState();
	const tab = newTab("Sheet1");
	state.doc.tabs.push(tab);
	state.data.set(tab.id, new Map());
	return state;
}

export function nextTabName(doc: Doc, base = "Sheet") {
	for (let n = doc.tabs.length + 1; n < 1000; n += 1) {
		const name = base + n;
		if (!doc.tabs.some((tab) => tab.name.toLowerCase() === name.toLowerCase())) return name;
	}
	return base + Date.now();
}
