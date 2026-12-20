import { parseInput } from "../engine/input";
import { cellId, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import type { NumFmt } from "../engine/format";
import { emptyState } from "../model/ops";
import { newId } from "../model/state";
import type { Cell, State, Style, TabMeta, Tone } from "../model/types";

/** What every file reader produces, before it becomes a workbook. Values are typed, so nothing is guessed from text. */
export type FileValue = string | number | boolean | null;
export type FileCell = { r: number; c: number; v: FileValue; /** Formula without "=". */ f?: string; fmt?: NumFmt; style?: Style; link?: string; note?: string; /** An Excel error such as #N/A. */ err?: string };
export type FileTab = { name: string; cells: FileCell[]; merges: Rect[]; colW: Record<number, number>; frozenR?: number; frozenC?: number; hidden?: boolean };
export type FileBook = { tabs: FileTab[]; notes: string[] };

export const IMPORT_LIMIT = { cells: 1_000_000 };

const TONES: [Tone, [number, number, number]][] = [["danger", [255, 199, 206]], ["warning", [255, 235, 156]], ["success", [198, 239, 206]], ["accent", [221, 235, 247]], ["muted", [237, 237, 237]]];
/** The tone closest to an RGB fill, or undefined for white and colours far from every tone. */
export function toneNear(rgb: string): Tone | undefined {
	const hex = rgb.replace(/^#/, "").slice(-6);
	if (!/^[0-9a-f]{6}$/i.test(hex)) return undefined;
	const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
	if (r > 250 && g > 250 && b > 250) return undefined;
	let best: Tone | undefined;
	let distance = 110;
	for (const [tone, [tr, tg, tb]] of TONES) {
		const d = Math.hypot(r - tr, g - tg, b - tb);
		if (d < distance) {
			distance = d;
			best = tone;
		}
	}
	return best;
}

const looksTyped = (text: string) => {
	if (text.startsWith("'")) return true;
	const parsed = parseInput(text);
	return parsed.formula !== null || typeof parsed.value !== "string" || parsed.fmt !== undefined;
};

/** Text that would be read as a number, formula or date when typed is kept as text with a leading apostrophe. */
export function textInput(text: string) {
	return looksTyped(text) ? "'" + text : text;
}

function cellFor(file: FileCell): Cell | null {
	const cell: Cell = {};
	if (file.f !== undefined && file.f !== "") cell.i = "=" + file.f;
	else if (file.err !== undefined) cell.i = "=" + (file.err === "#N/A" ? "NA()" : "1/0");
	else if (typeof file.v === "number") cell.i = String(file.v);
	else if (typeof file.v === "boolean") cell.i = file.v ? "TRUE" : "FALSE";
	else if (typeof file.v === "string" && file.v !== "") cell.i = textInput(file.v);
	if (file.fmt && file.fmt !== "general") cell.n = file.fmt;
	if (file.style && Object.keys(file.style).length) cell.s = file.style;
	if (file.link && cell.i !== undefined) cell.link = file.link;
	if (file.note) cell.note = file.note.slice(0, 2000);
	return cell.i === undefined && !cell.n && !cell.s && !cell.note ? null : cell;
}

/** Builds a workbook from what a file held. Cells outside the grid are dropped and counted in `notes`. */
export function stateFromFile(book: FileBook): { state: State; notes: string[] } {
	const state = emptyState();
	const notes = [...book.notes];
	const used = new Set<string>();
	let dropped = 0;
	const tabs = book.tabs.length ? book.tabs : [{ name: "Sheet1", cells: [], merges: [], colW: {} }];
	for (const source of tabs.slice(0, 50)) {
		let name = source.name.replace(/[\\/?*[\]:']/g, " ").trim().slice(0, 31) || "Sheet";
		for (let n = 2; used.has(name.toLowerCase()); n += 1) name = name.slice(0, 28) + " " + n;
		used.add(name.toLowerCase());
		const meta: TabMeta = { id: newId("t"), name };
		if (source.hidden && tabs.length > 1) meta.hidden = 1;
		if (source.frozenR) meta.frozenR = Math.min(100, source.frozenR);
		if (source.frozenC) meta.frozenC = Math.min(20, source.frozenC);
		const widths: Record<string, number> = {};
		for (const [col, width] of Object.entries(source.colW)) if (Number(col) < MAX_COLS) widths[col] = Math.max(20, Math.min(900, Math.round(width)));
		if (Object.keys(widths).length) meta.colW = widths;
		const merges = source.merges.filter((rect) => rect.r2 < MAX_ROWS && rect.c2 < MAX_COLS && (rect.r1 !== rect.r2 || rect.c1 !== rect.c2)).slice(0, 2000);
		if (merges.length) meta.merges = merges.map((rect) => ({ id: newId("m"), rect }));
		state.doc.tabs.push(meta);
		const cells = new Map<number, Cell>();
		state.data.set(meta.id, cells);
		for (const file of source.cells) {
			if (file.r < 0 || file.c < 0 || file.r >= MAX_ROWS || file.c >= MAX_COLS) {
				dropped += 1;
				continue;
			}
			const cell = cellFor(file);
			if (cell) cells.set(cellId(file.r, file.c), cell);
		}
	}
	if (dropped) notes.push(`${dropped} cells outside the ${MAX_ROWS.toLocaleString("en-US")} × ${MAX_COLS} grid were left out.`);
	return { state, notes };
}
