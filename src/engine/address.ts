/** Grid limits and A1 notation. Rows and columns are zero-based everywhere inside the engine. */
export const MAX_ROWS = 20_000;
export const MAX_COLS = 200;
export const BLOCK_ROWS = 128;

export type Rect = { r1: number; c1: number; r2: number; c2: number };

export function colName(col: number): string {
	let name = "";
	let n = col + 1;
	while (n > 0) {
		const rest = (n - 1) % 26;
		name = String.fromCharCode(65 + rest) + name;
		n = Math.floor((n - 1) / 26);
	}
	return name;
}

export function colIndex(letters: string): number {
	let n = 0;
	for (const char of letters.toUpperCase()) n = n * 26 + char.charCodeAt(0) - 64;
	return n - 1;
}

/** One number per cell, so a tab's cells fit a plain Map. */
export const cellId = (row: number, col: number) => row * MAX_COLS + col;
export const cellRow = (id: number) => Math.floor(id / MAX_COLS);
export const cellCol = (id: number) => id % MAX_COLS;
export const blockOf = (row: number) => Math.floor(row / BLOCK_ROWS);

export function a1(row: number, col: number) {
	return colName(col) + (row + 1);
}

export function parseA1(text: string): { row: number; col: number } | null {
	const match = /^\$?([A-Za-z]{1,3})\$?(\d{1,6})$/.exec(text.trim());
	if (!match) return null;
	const row = Number(match[2]) - 1;
	const col = colIndex(match[1]);
	return row < 0 || row >= MAX_ROWS || col >= MAX_COLS ? null : { row, col };
}

export function normalize(rect: Rect): Rect {
	return { r1: Math.min(rect.r1, rect.r2), c1: Math.min(rect.c1, rect.c2), r2: Math.max(rect.r1, rect.r2), c2: Math.max(rect.c1, rect.c2) };
}

export function parseRect(text: string): Rect | null {
	const [first, second] = text.split(":");
	const a = parseA1(first ?? "");
	if (!a) return null;
	const b = second === undefined ? a : parseA1(second);
	return b ? normalize({ r1: a.row, c1: a.col, r2: b.row, c2: b.col }) : null;
}

export function rectName(rect: Rect) {
	return rect.r1 === rect.r2 && rect.c1 === rect.c2 ? a1(rect.r1, rect.c1) : a1(rect.r1, rect.c1) + ":" + a1(rect.r2, rect.c2);
}

export const inRect = (rect: Rect, row: number, col: number) => row >= rect.r1 && row <= rect.r2 && col >= rect.c1 && col <= rect.c2;
export const rectArea = (rect: Rect) => (rect.r2 - rect.r1 + 1) * (rect.c2 - rect.c1 + 1);
