import { cellId, MAX_COLS, MAX_ROWS, normalize, type Rect } from "../engine/address";
import { compareValues, isError, toText, type V } from "../engine/values";
import type { Cell, Condition, TabMeta, Tone } from "../model/types";

export const ROW_H = 20;
export const HEADER_H = 24;
export const ROW_HEAD_W = 44;
export const DEFAULT_COL_W = 100;

export type Pos = { r: number; c: number };
export type Sel = { a: Pos; f: Pos };
export type Editing = { r: number; c: number; original: string; bar?: boolean; incomplete?: string };

export const rectOfSel = (sel: Sel): Rect => normalize({ r1: sel.a.r, c1: sel.a.c, r2: sel.f.r, c2: sel.f.c });
export const single = (r: number, c: number): Sel => ({ a: { r, c }, f: { r, c } });
export const wholeSheet = (): Sel => ({ a: { r: 0, c: 0 }, f: { r: MAX_ROWS - 1, c: MAX_COLS - 1 } });

export const TEXT_TONE: Record<Tone, string> = { danger: "text-danger", warning: "text-warning", success: "text-success", accent: "text-accent", muted: "text-fg-muted" };
export const FILL_TONE: Record<Tone, string> = { danger: "bg-danger-tint", warning: "bg-warning-tint", success: "bg-success-tint", accent: "bg-accent-tint", muted: "bg-surface-muted" };
export const TONES: Tone[] = ["danger", "warning", "success", "accent", "muted"];

export const colWidth = (tab: TabMeta, col: number) => tab.colW?.[String(col)] ?? DEFAULT_COL_W;

/** Left edge of each column, plus the total at the end. */
export function columnOffsets(savedWidths: TabMeta["colW"], widths: Record<string, number> = {}, collapsed?: ReadonlySet<number>) {
	const offsets = new Array<number>(MAX_COLS + 1);
	offsets[0] = 0;
	for (let c = 0; c < MAX_COLS; c += 1) offsets[c + 1] = offsets[c] + (collapsed?.has(c) ? 0 : widths[String(c)] ?? savedWidths?.[String(c)] ?? DEFAULT_COL_W);
	return offsets;
}

export function findColumn(offsets: number[], x: number) {
	let low = 0;
	let high = MAX_COLS - 1;
	while (low < high) {
		const mid = (low + high + 1) >> 1;
		if (offsets[mid] <= x) low = mid;
		else high = mid - 1;
	}
	return low;
}

/** The cell reached by Ctrl+arrow: to the edge of the block of data, or to the next block. */
export function jump(has: (r: number, c: number) => boolean, from: Pos, dr: number, dc: number): Pos {
	const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < MAX_ROWS && c < MAX_COLS;
	let { r, c } = from;
	const next = (rr: number, cc: number) => inside(rr + dr, cc + dc);
	if (!next(r, c)) return from;
	if (has(r, c) && has(r + dr, c + dc)) {
		while (next(r, c) && has(r + dr, c + dc)) {
			r += dr;
			c += dc;
		}
		return { r, c };
	}
	r += dr;
	c += dc;
	while (next(r, c) && !has(r, c)) {
		r += dr;
		c += dc;
	}
	return { r, c };
}

export function conditionTone(conditions: Condition[] | undefined, row: number, col: number, value: V): Condition | undefined {
	if (!conditions) return undefined;
	return conditions.find((rule) => {
		if (row < rule.rect.r1 || row > rule.rect.r2 || col < rule.rect.c1 || col > rule.rect.c2) return false;
		if (isError(value)) return false;
		const blank = value === null || value === "";
		if (rule.rule === "empty") return blank;
		if (blank) return false;
		if (rule.rule === "contains") return toText(value).toLowerCase().includes(rule.a.toLowerCase());
		const number = Number(rule.a);
		const compared = rule.a.trim() !== "" && !Number.isNaN(number) && typeof value === "number" ? compareValues(value, number) : compareValues(toText(value), rule.a);
		return rule.rule === "gt" ? compared > 0 : rule.rule === "lt" ? compared < 0 : rule.rule === "eq" ? compared === 0 : compared !== 0;
	});
}

/** What the last copy put on the clipboard, so a paste inside Sheets can keep formulas and formats. */
export const internalClip: { text: string; r: number; c: number; grid: (Cell | undefined)[][]; cut: Rect | null; tab: string } = { text: "", r: 0, c: 0, grid: [], cut: null, tab: "" };

export function tsv(rows: string[][]) {
	return rows.map((row) => row.map((value) => (/[\t\n"]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value)).join("\t")).join("\n");
}

export function parseTsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	for (let i = 0; i < text.length; i += 1) {
		const char = text[i];
		if (quoted) {
			if (char === '"' && text[i + 1] === '"') {
				field += '"';
				i += 1;
			} else if (char === '"') quoted = false;
			else field += char;
		} else if (char === '"' && field === "") quoted = true;
		else if (char === "\t") {
			row.push(field);
			field = "";
		} else if (char === "\n" || char === "\r") {
			if (char === "\r" && text[i + 1] === "\n") i += 1;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else field += char;
	}
	if (field !== "" || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

export const cellKey = (row: number, col: number) => cellId(row, col);
