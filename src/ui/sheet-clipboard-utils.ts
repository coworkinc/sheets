import { cellId, MAX_COLS, MAX_ROWS } from "../engine/address";
import { formatValue } from "../engine/format";
import { parseInput } from "../engine/input";
import { shiftFormula } from "../engine/parser";
import { toText, type V } from "../engine/values";
import { mergedStyle, pasteCellsOps, pasteTextOps } from "../model/edit";
import { overlaps } from "../model/formatting";
import { pasteRangeRules } from "../model/menu-edits";
import { SheetsProblem } from "../model/ops";
import type { Cell, CellPatch, Op } from "../model/types";
import { issueText } from "./api";
import { clipboardTableOps } from "./clipboard-table-utils";
import { internalClip, parseTsv, tsv } from "./grid-utils";
import type { PasteMode, SheetClipboard, SheetClipboardReader, SheetMenuSelection } from "./menu-command-types";

const COPY_ROWS = 2001;
const COPY_COLS = 101;
const clipboardSnapshots = new WeakMap<SheetClipboard["grid"], SheetClipboard>();

export function captureSheetClipboard({ wb, tab, rect, locale }: SheetMenuSelection): SheetClipboard {
	const state = wb.state!;
	const { calc } = wb.engine!;
	const cells = state.data.get(tab.id)!;
	const grid: SheetClipboard["grid"] = [];
	const values: V[][] = [];
	const formatted: string[][] = [];
	for (let r = rect.r1; r <= Math.min(rect.r2, rect.r1 + COPY_ROWS - 1); r += 1) {
		const row: (Cell | undefined)[] = [];
		const rowValues: V[] = [];
		const rowText: string[] = [];
		for (let c = rect.c1; c <= Math.min(rect.c2, rect.c1 + COPY_COLS - 1); c += 1) {
			const cell = cells.get(cellId(r, c));
			const value = calc.get(tab.id, r, c);
			row.push(cell);
			rowValues.push(value);
			rowText.push(formatValue(value, { fmt: cell?.n, decimals: cell?.d, currency: state.doc.currency, locale }).text);
		}
		grid.push(row);
		values.push(rowValues);
		formatted.push(rowText);
	}
	return { r: rect.r1, c: rect.c1, grid, values, text: tsv(formatted), colW: tab.colW, sheetStyle: tab.style, validation: tab.valid?.slice(), conditions: tab.cond?.slice() };
}

export function rememberSheetClipboard(clipboard: SheetClipboard, { tab, rect }: SheetMenuSelection, cut: boolean) {
	clipboardSnapshots.set(clipboard.grid, clipboard);
	Object.assign(internalClip, { text: clipboard.text, r: clipboard.r, c: clipboard.c, grid: clipboard.grid, cut: cut ? rect : null, tab: tab.id });
}

export function fitsSheetClipboard({ r1, r2, c1, c2 }: SheetMenuSelection["rect"]) {
	return r2 - r1 < COPY_ROWS && c2 - c1 < COPY_COLS;
}

export function asSheetLiteral(value: V) {
	if (typeof value !== "string") return toText(value);
	const parsed = parseInput(value);
	return parsed.formula || parsed.value !== value ? "'" + value : value;
}

function pastePatch(mode: PasteMode, clipboard: SheetClipboard, source: Cell | undefined, current: Cell | undefined, y: number, x: number, dr: number, dc: number): CellPatch | undefined {
	if (mode === "values") return { i: asSheetLiteral(clipboard.values[y][x]) || null, link: null, src: null, image: null };
	if (mode === "formulas") {
		if (!source?.i || !parseInput(source.i).formula) return;
		return { i: shiftFormula(source.i, dr, dc), link: null, src: null, image: null };
	}
	const style = mergedStyle(clipboard.sheetStyle, source?.s);
	const patch = { n: source?.n ?? null, d: source?.d ?? null, s: style ?? null };
	if (mode === "formats") return patch;
	if (mode === "withoutBorders") {
		const { edges: _edges, bd: _border, ...rest } = style ?? {};
		const borders = { ...(current?.s?.edges && { edges: current.s.edges }), ...(current?.s?.bd && { bd: current.s.bd }) };
		const merged = { ...rest, ...borders };
		return { ...patch, s: Object.keys(merged).length ? merged : null, i: source?.i === undefined ? null : shiftFormula(source.i, dr, dc), link: source?.link ?? null, src: null, note: source?.note ?? null, image: source?.image ?? null };
	}
	return { ...patch, i: source?.i === undefined ? null : shiftFormula(source.i, dr, dc), link: source?.link ?? null, src: null, note: source?.note ?? null, image: source?.image ?? null };
}

export function pasteGridClipboard(selection: SheetMenuSelection, data: DataTransfer) {
	try {
		selection.wb.commit(sheetPasteOps(selection, data.getData("text/plain"), "all", data.getData("text/html")), "Paste");
	} catch (failure) {
		selection.wb.setNotice(issueText(failure));
	}
}

export async function readSheetClipboard(mode: PasteMode) {
	const clipboard: SheetClipboardReader = navigator.clipboard;
	if (mode === "all" && typeof clipboard?.read === "function") {
		try {
			const items = await clipboard.read({ unsanitized: ["text/html"] });
			const item = items.find((entry) => entry.types.includes("text/html") || entry.types.includes("text/plain"));
			if (!item) return { html: "", text: "" };
			const [html, text] = await Promise.all(["text/html", "text/plain"].map(async (type) => {
				if (!item.types.includes(type)) return "";
				return item.getType(type).then((blob) => blob.text()).catch(() => "");
			}));
			if (html || text) return { html, text };
		} catch {
			// Browsers that restrict rich clipboard reads can still allow plain text.
		}
	}
	return { html: "", text: await clipboard.readText() };
}

export function sheetPasteOps(selection: SheetMenuSelection, text: string, mode: PasteMode, html = ""): Op[] {
	if (mode === "all" && html) {
		const ops = clipboardTableOps(selection, html);
		if (ops) return ops;
	}
	const { wb, tab, rect } = selection;
	const cells = wb.state!.data.get(tab.id)!;
	const target = { r: rect.r1, c: rect.c1 };
	const clipboard = text === internalClip.text ? clipboardSnapshots.get(internalClip.grid) : undefined;
	if (!clipboard) {
		if (!text) {
			if (mode === "all") return [];
			throw new SheetsProblem("The clipboard has no spreadsheet text to paste.");
		}
		if (mode !== "all" && mode !== "values" && mode !== "transpose") throw new SheetsProblem("Copy cells within Sheets to use this paste option.");
		const rows = parseTsv(text.replace(/\n$/, ""));
		if (mode === "values") return pasteTextOps(tab.id, target, rows.map((row) => row.map((value) => /^[=']/.test(value) ? "'" + value : value)), cells);
		if (mode === "transpose") {
			const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
			return pasteTextOps(tab.id, target, Array.from({ length: Math.min(width, MAX_ROWS - target.r) }, (_, c) => rows.slice(0, MAX_COLS - target.c).map((row) => row[c] ?? "")), cells);
		}
		return pasteTextOps(tab.id, target, rows, cells);
	}
	if (mode === "all") return pasteCellsOps(tab.id, clipboard, target, cells);
	if (mode === "conditional" || mode === "validation") {
		const to = { r1: target.r, c1: target.c, r2: Math.min(MAX_ROWS - 1, target.r + clipboard.grid.length - 1), c2: Math.min(MAX_COLS - 1, target.c + clipboard.grid[0].length - 1) };
		if (wb.meta.role !== "owner" && tab.locks?.some((lock) => overlaps(lock.rect, to))) throw new SheetsProblem("The destination includes a protected range.");
		const from = { r1: clipboard.r, c1: clipboard.c, r2: clipboard.r + to.r2 - to.r1, c2: clipboard.c + to.c2 - to.c1 };
		const patch = mode === "conditional"
			? { cond: pasteRangeRules(clipboard.conditions ?? [], tab.cond ?? [], from, to) }
			: { valid: pasteRangeRules(clipboard.validation ?? [], tab.valid ?? [], from, to) };
		return [{ k: "tabMeta", id: tab.id, patch }];
	}
	if (mode === "widths") {
		const colW = { ...tab.colW };
		for (let x = 0; x < clipboard.grid[0].length && target.c + x < MAX_COLS; x += 1) {
			const width = clipboard.colW?.[String(clipboard.c + x)];
			if (width === undefined) delete colW[String(target.c + x)];
			else colW[String(target.c + x)] = width;
		}
		return [{ k: "tabMeta", id: tab.id, patch: { colW } }];
	}
	const ops: Op[] = [];
	clipboard.grid.forEach((row, y) => row.forEach((cell, x) => {
		const r = target.r + (mode === "transpose" ? x : y);
		const c = target.c + (mode === "transpose" ? y : x);
		if (r >= MAX_ROWS || c >= MAX_COLS) return;
		const current = cells.get(cellId(r, c));
		const patch = pastePatch(mode, clipboard, cell, current, y, x, r - clipboard.r - y, c - clipboard.c - x);
		if (patch) ops.push({ k: "set", tab: tab.id, r, c, p: patch, ...(patch.i !== undefined && { prev: current?.i ?? null }) });
	}));
	return ops;
}

