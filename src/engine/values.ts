/** Values a formula can produce, and the conversions between them. */
export class CellError {
	constructor(readonly code: string) {}
	toString() {
		return this.code;
	}
}

export const E = {
	DIV0: new CellError("#DIV/0!"),
	VALUE: new CellError("#VALUE!"),
	REF: new CellError("#REF!"),
	NAME: new CellError("#NAME?"),
	NA: new CellError("#N/A"),
	NUM: new CellError("#NUM!"),
	CIRC: new CellError("#CIRC!"),
	SYNTAX: new CellError("#ERROR!"),
	SPILL: new CellError("#SPILL!"),
} as const;

const BY_CODE = new Map<string, CellError>(Object.values(E).map((error) => [error.code, error]));
export const errorFor = (code: string) => BY_CODE.get(code.toUpperCase());

export type V = number | string | boolean | null | CellError;

export const isError = (value: unknown): value is CellError => value instanceof CellError;

/** Days since 1899-12-30, the day numbering other spreadsheets use. */
const EPOCH = Date.UTC(1899, 11, 30);
export function serialFromDate(year: number, month: number, day: number) {
	return Math.round((Date.UTC(year, month - 1, day) - EPOCH) / 86_400_000);
}
export function dateFromSerial(serial: number) {
	const date = new Date(EPOCH + Math.floor(serial) * 86_400_000);
	return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), weekday: date.getUTCDay() };
}
export function todaySerial(now = new Date()) {
	return serialFromDate(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
}

export function toNumber(value: V): number | CellError {
	if (isError(value)) return value;
	if (typeof value === "number") return value;
	if (value === null || value === "") return 0;
	if (typeof value === "boolean") return value ? 1 : 0;
	const text = value.trim().replace(/,/g, "");
	if (text !== "" && /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%?$/i.test(text)) {
		const number = Number(text.replace(/%$/, ""));
		return text.endsWith("%") ? number / 100 : number;
	}
	return E.VALUE;
}

export function toText(value: V): string {
	if (isError(value)) return value.code;
	if (value === null) return "";
	if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
	if (typeof value === "number") return Number.isFinite(value) ? String(Number(value.toPrecision(15))) : "";
	return value;
}

export function toBool(value: V): boolean | CellError {
	if (isError(value)) return value;
	if (typeof value === "boolean") return value;
	if (typeof value === "number") return value !== 0;
	if (value === null || value === "") return false;
	const upper = value.toUpperCase();
	if (upper === "TRUE") return true;
	if (upper === "FALSE") return false;
	return E.VALUE;
}

/** Ordering used by comparison operators and lookups: numbers < text < booleans, text without case. */
export function compareValues(a: V, b: V): number {
	const rank = (value: V) => (typeof value === "number" || value === null ? 0 : typeof value === "string" ? 1 : 2);
	const left = a === null ? 0 : a;
	const right = b === null ? 0 : b;
	if (rank(a) !== rank(b)) {
		if (a === null && typeof b === "string") return "".localeCompare(b);
		if (b === null && typeof a === "string") return a.localeCompare("");
		return rank(a) - rank(b);
	}
	if (typeof left === "string" && typeof right === "string") return left.toLowerCase() < right.toLowerCase() ? -1 : left.toLowerCase() > right.toLowerCase() ? 1 : 0;
	return Number(left) - Number(right);
}

/** A rectangle of cells passed to a function, not yet read. */
export class Rng {
	/** A computed block of values (a spilled result) has no place in the sheet; `grid` holds it. */
	constructor(readonly tab: string, readonly r1: number, readonly c1: number, readonly r2: number, readonly c2: number, readonly grid?: V[][]) {}
	static of(grid: V[][]) {
		const rows = Math.max(1, grid.length);
		const cols = Math.max(1, ...grid.map((row) => row.length));
		return new Rng("", 0, 0, rows - 1, cols - 1, grid.length ? grid : [[null]]);
	}
	get rows() {
		return this.r2 - this.r1 + 1;
	}
	get cols() {
		return this.c2 - this.c1 + 1;
	}
}
