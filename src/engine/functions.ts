import { dateFromSerial, compareValues, E, isError, Rng, serialFromDate, todaySerial, toBool, toNumber, toText, CellError, type V } from "./values";
import { textFunction } from "./format";
import type { Calc } from "./calc";

export type Arg = V | Rng;
export type Ctx = { calc: Calc; tab: string; row: number; col: number };
type Fn = (args: Arg[], ctx: Ctx) => V | Rng;

const scalar = (arg: Arg | undefined, ctx: Ctx): V => (arg === undefined ? null : ctx.calc.scalar(arg));

/** A range or block as rows of values; a single value is a 1x1 block. */
function gridOf(arg: Arg | undefined, ctx: Ctx): V[][] {
	if (!(arg instanceof Rng)) return [[arg ?? null]];
	const { rows, cols } = ctx.calc.span(arg);
	const out: V[][] = [];
	for (let i = 0; i < Math.max(rows, arg.grid ? arg.rows : 1); i += 1) {
		const line: V[] = [];
		for (let j = 0; j < Math.max(cols, arg.grid ? arg.cols : 1); j += 1) line.push(ctx.calc.at(arg, i, j));
		out.push(line);
	}
	return out;
}

const blank = (line: V[]) => line.every((value) => value === null || value === "");
/** Drops trailing empty rows, which a whole-column reference would otherwise include. */
function trimmed(grid: V[][]) {
	let end = grid.length;
	while (end > 1 && blank(grid[end - 1])) end -= 1;
	return grid.slice(0, end);
}

function num(arg: Arg | undefined, ctx: Ctx): number | CellError {
	return toNumber(scalar(arg, ctx));
}

/** Numbers from arguments: ranges contribute only their numbers, direct arguments are converted. */
function numbers(args: Arg[], ctx: Ctx): number[] | CellError {
	const out: number[] = [];
	for (const arg of args) {
		if (arg instanceof Rng) {
			for (const value of ctx.calc.cells(arg)) {
				if (isError(value)) return value;
				if (typeof value === "number") out.push(value);
			}
		} else {
			if (arg === null) continue;
			const value = toNumber(arg);
			if (isError(value)) return value;
			out.push(value);
		}
	}
	return out;
}

function everyValue(args: Arg[], ctx: Ctx): V[] {
	return args.flatMap((arg) => (arg instanceof Rng ? [...ctx.calc.cells(arg)] : [arg]));
}

const math = (name: string, f: (n: number) => number): [string, Fn] => [name, (args, ctx) => {
	const value = num(args[0], ctx);
	if (isError(value)) return value;
	const result = f(value);
	return Number.isFinite(result) ? result : E.NUM;
}];

/** Builds the test for COUNTIF and its relatives from a criterion such as ">5", "apple*" or 3. */
export function criterion(criteria: V): (value: V) => boolean {
	if (typeof criteria === "number") return (value) => typeof value === "number" && value === criteria;
	if (typeof criteria === "boolean") return (value) => value === criteria;
	const text = toText(criteria);
	const match = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(text)!;
	const op = match[1] ?? "=";
	const rest = match[2];
	const number = rest.trim() !== "" && !Number.isNaN(Number(rest)) ? Number(rest) : null;
	const pattern = new RegExp("^" + rest.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
	return (value) => {
		if (isError(value)) return false;
		if (op === "=" || op === "<>") {
			let equal: boolean;
			if (rest === "") equal = value === null || value === "";
			else if (number !== null) equal = (typeof value === "number" && value === number) || (typeof value === "string" && value.trim() !== "" && Number(value) === number);
			else equal = typeof value === "string" ? pattern.test(value) : value === null ? false : pattern.test(toText(value));
			return op === "=" ? equal : !equal;
		}
		if (number !== null) {
			if (typeof value !== "number") return false;
			return op === "<" ? value < number : op === ">" ? value > number : op === "<=" ? value <= number : value >= number;
		}
		if (typeof value !== "string") return false;
		const order = value.toLowerCase().localeCompare(rest.toLowerCase());
		return op === "<" ? order < 0 : op === ">" ? order > 0 : op === "<=" ? order <= 0 : order >= 0;
	};
}

type Pair = { range: Rng; test: (value: V) => boolean };
function pairs(args: Arg[], ctx: Ctx): Pair[] | CellError {
	const out: Pair[] = [];
	for (let i = 0; i + 1 < args.length; i += 2) {
		const range = args[i];
		if (!(range instanceof Rng)) return E.VALUE;
		const test = scalar(args[i + 1], ctx);
		if (isError(test)) return test;
		out.push({ range, test: criterion(test) });
	}
	return out;
}

/** Positions (within the first range) where every pair matches. */
function matching(list: Pair[], ctx: Ctx): [number, number][] | CellError {
	if (!list.length) return E.VALUE;
	const first = list[0].range;
	if (list.some((pair) => pair.range.rows !== first.rows || pair.range.cols !== first.cols)) return E.VALUE;
	const { rows, cols } = ctx.calc.span(first);
	const hits: [number, number][] = [];
	for (let i = 0; i < rows; i += 1) {
		for (let j = 0; j < cols; j += 1) if (list.every((pair) => pair.test(ctx.calc.at(pair.range, i, j)))) hits.push([i, j]);
	}
	return hits;
}

function sumWhere(sumRange: Rng, list: Pair[], ctx: Ctx): number[] | CellError {
	const hits = matching(list, ctx);
	if (isError(hits)) return hits;
	if (sumRange.rows !== list[0].range.rows || sumRange.cols !== list[0].range.cols) return E.VALUE;
	const out: number[] = [];
	for (const [i, j] of hits) {
		const value = ctx.calc.at(sumRange, i, j);
		if (isError(value)) return value;
		if (typeof value === "number") out.push(value);
	}
	return out;
}

function lookupIndex(key: V, range: Rng, ctx: Ctx, byRow: boolean, exact: boolean): number {
	const length = byRow ? range.rows : range.cols;
	const limit = Math.min(length, byRow ? ctx.calc.span(range).rows : ctx.calc.span(range).cols);
	const read = (index: number) => (byRow ? ctx.calc.at(range, index, 0) : ctx.calc.at(range, 0, index));
	if (exact) {
		for (let i = 0; i < limit; i += 1) {
			const value = read(i);
			if (value !== null && !isError(value) && compareValues(value, key) === 0) return i;
		}
		return -1;
	}
	let found = -1;
	for (let i = 0; i < limit; i += 1) {
		const value = read(i);
		if (value === null || isError(value)) continue;
		if (compareValues(value, key) <= 0) found = i;
		else break;
	}
	return found;
}

const text = (arg: Arg | undefined, ctx: Ctx) => toText(scalar(arg, ctx));

function dateParts(arg: Arg | undefined, ctx: Ctx) {
	const value = num(arg, ctx);
	return isError(value) ? value : dateFromSerial(value);
}

export const FUNCTIONS: Record<string, Fn> = {
	SUM: (args, ctx) => { const list = numbers(args, ctx); return isError(list) ? list : list.reduce((a, b) => a + b, 0); },
	PRODUCT: (args, ctx) => { const list = numbers(args, ctx); return isError(list) ? list : list.reduce((a, b) => a * b, 1); },
	AVERAGE: (args, ctx) => { const list = numbers(args, ctx); return isError(list) ? list : list.length ? list.reduce((a, b) => a + b, 0) / list.length : E.DIV0; },
	MIN: (args, ctx) => { const list = numbers(args, ctx); return isError(list) ? list : list.length ? Math.min(...list) : 0; },
	MAX: (args, ctx) => { const list = numbers(args, ctx); return isError(list) ? list : list.length ? Math.max(...list) : 0; },
	MEDIAN: (args, ctx) => {
		const list = numbers(args, ctx);
		if (isError(list)) return list;
		if (!list.length) return E.NUM;
		const sorted = [...list].sort((a, b) => a - b);
		const middle = Math.floor(sorted.length / 2);
		return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
	},
	COUNT: (args, ctx) => everyValue(args, ctx).filter((value) => typeof value === "number").length,
	COUNTA: (args, ctx) => everyValue(args, ctx).filter((value) => value !== null && value !== "").length,
	COUNTBLANK: (args, ctx) => {
		const range = args[0];
		if (!(range instanceof Rng)) return scalar(range, ctx) === null || scalar(range, ctx) === "" ? 1 : 0;
		const filled = [...ctx.calc.cells(range)].filter((value) => value !== null && value !== "").length;
		return range.rows * range.cols - filled;
	},
	LARGE: (args, ctx) => {
		const list = numbers([args[0]], ctx);
		const k = num(args[1], ctx);
		if (isError(list)) return list;
		if (isError(k)) return k;
		return k >= 1 && k <= list.length ? [...list].sort((a, b) => b - a)[Math.floor(k) - 1] : E.NUM;
	},
	SMALL: (args, ctx) => {
		const list = numbers([args[0]], ctx);
		const k = num(args[1], ctx);
		if (isError(list)) return list;
		if (isError(k)) return k;
		return k >= 1 && k <= list.length ? [...list].sort((a, b) => a - b)[Math.floor(k) - 1] : E.NUM;
	},
	SUMPRODUCT: (args, ctx) => {
		const ranges = args.filter((arg): arg is Rng => arg instanceof Rng);
		if (!ranges.length || ranges.length !== args.length || ranges.some((range) => range.rows !== ranges[0].rows || range.cols !== ranges[0].cols)) return E.VALUE;
		const { rows, cols } = ctx.calc.span(ranges[0]);
		let total = 0;
		for (let i = 0; i < rows; i += 1) {
			for (let j = 0; j < cols; j += 1) {
				let product = 1;
				for (const range of ranges) {
					const value = ctx.calc.at(range, i, j);
					if (isError(value)) return value;
					product *= typeof value === "number" ? value : 0;
				}
				total += product;
			}
		}
		return total;
	},
	...Object.fromEntries([
		math("ABS", Math.abs), math("INT", Math.floor), math("SQRT", Math.sqrt), math("EXP", Math.exp), math("LN", Math.log),
		math("LOG10", Math.log10), math("SIGN", Math.sign),
	]),
	ROUND: (args, ctx) => roundTo(args, ctx, (value, factor) => Math.round(Math.abs(value) * factor) / factor * Math.sign(value)),
	ROUNDUP: (args, ctx) => roundTo(args, ctx, (value, factor) => Math.ceil(Math.abs(value) * factor - 1e-9) / factor * Math.sign(value)),
	ROUNDDOWN: (args, ctx) => roundTo(args, ctx, (value, factor) => Math.floor(Math.abs(value) * factor + 1e-9) / factor * Math.sign(value)),
	MOD: (args, ctx) => {
		const a = num(args[0], ctx);
		const b = num(args[1], ctx);
		if (isError(a)) return a;
		if (isError(b)) return b;
		return b === 0 ? E.DIV0 : a - b * Math.floor(a / b);
	},
	POWER: (args, ctx) => {
		const a = num(args[0], ctx);
		const b = num(args[1], ctx);
		if (isError(a)) return a;
		if (isError(b)) return b;
		const result = Math.pow(a, b);
		return Number.isFinite(result) ? result : E.NUM;
	},
	AND: (args, ctx) => logic(args, ctx, true),
	OR: (args, ctx) => logic(args, ctx, false),
	NOT: (args, ctx) => { const value = toBool(scalar(args[0], ctx)); return isError(value) ? value : !value; },
	TRUE: () => true,
	FALSE: () => false,
	NA: () => E.NA,
	ISBLANK: (args, ctx) => scalar(args[0], ctx) === null,
	ISNUMBER: (args, ctx) => typeof scalar(args[0], ctx) === "number",
	ISTEXT: (args, ctx) => typeof scalar(args[0], ctx) === "string",
	ISERROR: (args, ctx) => isError(scalar(args[0], ctx)),
	ISNA: (args, ctx) => scalar(args[0], ctx) === E.NA,
	SUMIF: (args, ctx) => {
		const range = args[0];
		if (!(range instanceof Rng)) return E.VALUE;
		const sumRange = args[2] instanceof Rng ? args[2] : range;
		const list = pairs([range, args[1]], ctx);
		if (isError(list)) return list;
		const values = sumWhere(sumRange, list, ctx);
		return isError(values) ? values : values.reduce((a, b) => a + b, 0);
	},
	SUMIFS: (args, ctx) => {
		const sumRange = args[0];
		if (!(sumRange instanceof Rng)) return E.VALUE;
		const list = pairs(args.slice(1), ctx);
		if (isError(list)) return list;
		const values = sumWhere(sumRange, list, ctx);
		return isError(values) ? values : values.reduce((a, b) => a + b, 0);
	},
	AVERAGEIF: (args, ctx) => {
		const range = args[0];
		if (!(range instanceof Rng)) return E.VALUE;
		const list = pairs([range, args[1]], ctx);
		if (isError(list)) return list;
		const values = sumWhere(args[2] instanceof Rng ? args[2] : range, list, ctx);
		if (isError(values)) return values;
		return values.length ? values.reduce((a, b) => a + b, 0) / values.length : E.DIV0;
	},
	COUNTIF: (args, ctx) => {
		const list = pairs(args, ctx);
		if (isError(list)) return list;
		const hits = matching(list, ctx);
		return isError(hits) ? hits : hits.length;
	},
	COUNTIFS: (args, ctx) => {
		const list = pairs(args, ctx);
		if (isError(list)) return list;
		const hits = matching(list, ctx);
		return isError(hits) ? hits : hits.length;
	},
	VLOOKUP: (args, ctx) => {
		const key = scalar(args[0], ctx);
		const range = args[1];
		const column = num(args[2], ctx);
		if (isError(key)) return key;
		if (!(range instanceof Rng)) return E.VALUE;
		if (isError(column)) return column;
		if (column < 1 || column > range.cols) return E.REF;
		const approximate = args.length > 3 ? toBool(scalar(args[3], ctx)) : true;
		if (isError(approximate)) return approximate;
		const row = lookupIndex(key, range, ctx, true, !approximate);
		return row < 0 ? E.NA : ctx.calc.at(range, row, Math.floor(column) - 1);
	},
	HLOOKUP: (args, ctx) => {
		const key = scalar(args[0], ctx);
		const range = args[1];
		const rowNumber = num(args[2], ctx);
		if (isError(key)) return key;
		if (!(range instanceof Rng)) return E.VALUE;
		if (isError(rowNumber)) return rowNumber;
		if (rowNumber < 1 || rowNumber > range.rows) return E.REF;
		const approximate = args.length > 3 ? toBool(scalar(args[3], ctx)) : true;
		if (isError(approximate)) return approximate;
		const column = lookupIndex(key, range, ctx, false, !approximate);
		return column < 0 ? E.NA : ctx.calc.at(range, Math.floor(rowNumber) - 1, column);
	},
	XLOOKUP: (args, ctx) => {
		const key = scalar(args[0], ctx);
		const lookup = args[1];
		const result = args[2];
		if (isError(key)) return key;
		if (!(lookup instanceof Rng) || !(result instanceof Rng)) return E.VALUE;
		const byRow = lookup.cols === 1;
		if (!byRow && lookup.rows !== 1) return E.VALUE;
		const mode = args.length > 4 ? num(args[4], ctx) : 0;
		if (isError(mode)) return mode;
		const limit = Math.min(byRow ? lookup.rows : lookup.cols, byRow ? ctx.calc.span(lookup).rows : ctx.calc.span(lookup).cols);
		let best = -1;
		for (let i = 0; i < limit; i += 1) {
			const value = byRow ? ctx.calc.at(lookup, i, 0) : ctx.calc.at(lookup, 0, i);
			if (value === null || isError(value)) continue;
			const order = compareValues(value, key);
			if (order === 0) { best = i; break; }
			if (mode === -1 && order < 0 && (best < 0 || compareValues(value, byRow ? ctx.calc.at(lookup, best, 0) : ctx.calc.at(lookup, 0, best)) > 0)) best = i;
			if (mode === 1 && order > 0 && (best < 0 || compareValues(value, byRow ? ctx.calc.at(lookup, best, 0) : ctx.calc.at(lookup, 0, best)) < 0)) best = i;
		}
		if (best < 0) return args.length > 3 ? scalar(args[3], ctx) : E.NA;
		return byRow ? ctx.calc.at(result, best, 0) : ctx.calc.at(result, 0, best);
	},
	MATCH: (args, ctx) => {
		const key = scalar(args[0], ctx);
		const range = args[1];
		const type = args.length > 2 ? num(args[2], ctx) : 1;
		if (isError(key)) return key;
		if (!(range instanceof Rng)) return E.VALUE;
		if (isError(type)) return type;
		const byRow = range.cols === 1;
		if (!byRow && range.rows !== 1) return E.NA;
		const index = lookupIndex(key, range, ctx, byRow, type === 0);
		return index < 0 ? E.NA : index + 1;
	},
	INDEX: (args, ctx) => {
		const range = args[0];
		if (!(range instanceof Rng)) return scalar(range, ctx);
		const row = args.length > 1 ? num(args[1], ctx) : 1;
		const col = args.length > 2 ? num(args[2], ctx) : 1;
		if (isError(row)) return row;
		if (isError(col)) return col;
		const r = range.cols > 1 && range.rows === 1 && args.length === 2 ? 1 : row;
		const c = range.cols > 1 && range.rows === 1 && args.length === 2 ? row : col;
		if (r < 1 || c < 1 || r > range.rows || c > range.cols) return E.REF;
		return ctx.calc.at(range, Math.floor(r) - 1, Math.floor(c) - 1);
	},

	FILTER: (args, ctx) => {
		const source = trimmed(gridOf(args[0], ctx));
		const test = gridOf(args[1], ctx);
		const byRow = test.length > 1 || test[0].length === 1;
		const keep = (index: number) => {
			const flag = byRow ? test[index]?.[0] : test[0]?.[index];
			return flag !== undefined && flag !== null && !isError(flag) && toBool(flag) === true;
		};
		for (const line of test) for (const value of line) if (isError(value)) return value;
		const out = byRow ? source.filter((_line, index) => keep(index)) : source.map((line) => line.filter((_v, index) => keep(index)));
		if (!out.length || !out[0].length) return args.length > 2 ? scalar(args[2], ctx) : E.NA;
		return Rng.of(out);
	},
	SORT: (args, ctx) => {
		const grid = trimmed(gridOf(args[0], ctx));
		const index = args.length > 1 ? num(args[1], ctx) : 1;
		const order = args.length > 2 ? num(args[2], ctx) : 1;
		const byCol = args.length > 3 ? toBool(scalar(args[3], ctx)) : false;
		if (isError(index)) return index;
		if (isError(order)) return order;
		if (isError(byCol)) return byCol;
		const source = byCol ? grid[0].map((_v, j) => grid.map((line) => line[j])) : grid;
		if (index < 1 || index > source[0].length) return E.VALUE;
		const sorted = [...source].sort((a, b) => compareValues(a[Math.floor(index) - 1], b[Math.floor(index) - 1]) * (order < 0 ? -1 : 1));
		return Rng.of(byCol ? sorted[0].map((_v, j) => sorted.map((line) => line[j])) : sorted);
	},
	SORTBY: (args, ctx) => {
		const grid = trimmed(gridOf(args[0], ctx));
		const keys: { values: V[]; sign: number }[] = [];
		for (let i = 1; i < args.length; i += 2) {
			const values = gridOf(args[i], ctx).flat();
			const order = i + 1 < args.length ? num(args[i + 1], ctx) : 1;
			if (isError(order)) return order;
			if (values.length < grid.length) return E.VALUE;
			keys.push({ values, sign: order < 0 ? -1 : 1 });
		}
		const order = grid.map((_line, index) => index).sort((a, b) => {
			for (const key of keys) {
				const result = compareValues(key.values[a], key.values[b]) * key.sign;
				if (result) return result;
			}
			return a - b;
		});
		return Rng.of(order.map((index) => grid[index]));
	},
	UNIQUE: (args, ctx) => {
		const grid = trimmed(gridOf(args[0], ctx));
		const byCol = args.length > 1 ? toBool(scalar(args[1], ctx)) : false;
		const once = args.length > 2 ? toBool(scalar(args[2], ctx)) : false;
		if (isError(byCol)) return byCol;
		if (isError(once)) return once;
		const source = byCol ? grid[0].map((_v, j) => grid.map((line) => line[j])) : grid;
		const counts = new Map<string, number>();
		const sign = (line: V[]) => JSON.stringify(line.map((value) => (typeof value === "string" ? value.toLowerCase() : isError(value) ? value.code : value)));
		for (const line of source) counts.set(sign(line), (counts.get(sign(line)) ?? 0) + 1);
		const seen = new Set<string>();
		const out = source.filter((line) => {
			const key = sign(line);
			if (once ? counts.get(key) !== 1 : seen.has(key)) return false;
			seen.add(key);
			return true;
		});
		if (!out.length) return E.NA;
		return Rng.of(byCol ? out[0].map((_v, j) => out.map((line) => line[j])) : out);
	},
	SEQUENCE: (args, ctx) => {
		const rows = num(args[0], ctx);
		const cols = args.length > 1 ? num(args[1], ctx) : 1;
		const start = args.length > 2 ? num(args[2], ctx) : 1;
		const step = args.length > 3 ? num(args[3], ctx) : 1;
		for (const value of [rows, cols, start, step]) if (isError(value)) return value;
		if ((rows as number) < 1 || (cols as number) < 1 || (rows as number) * (cols as number) > 100_000) return E.VALUE;
		const out: V[][] = [];
		for (let i = 0; i < Math.floor(rows as number); i += 1) out.push(Array.from({ length: Math.floor(cols as number) }, (_v, j) => (start as number) + (i * Math.floor(cols as number) + j) * (step as number)));
		return Rng.of(out);
	},
	TRANSPOSE: (args, ctx) => {
		const grid = gridOf(args[0], ctx);
		return Rng.of(grid[0].map((_v, j) => grid.map((line) => line[j] ?? null)));
	},
	HSTACK: (args, ctx) => {
		const parts = args.map((arg) => gridOf(arg, ctx));
		const rows = Math.max(...parts.map((part) => part.length));
		return Rng.of(Array.from({ length: rows }, (_v, i) => parts.flatMap((part) => (part[i] ?? Array.from({ length: part[0].length }, () => E.NA)))));
	},
	VSTACK: (args, ctx) => {
		const parts = args.map((arg) => gridOf(arg, ctx));
		const cols = Math.max(...parts.map((part) => part[0].length));
		return Rng.of(parts.flatMap((part) => part.map((line) => Array.from({ length: cols }, (_v, j) => (j < line.length ? line[j] : E.NA)))));
	},
	TEXTSPLIT: (args, ctx) => {
		const source = text(args[0], ctx);
		const column = text(args[1], ctx);
		const row = args.length > 2 ? text(args[2], ctx) : "";
		if (column === "") return E.VALUE;
		const lines = row === "" ? [source] : source.split(row);
		return Rng.of(lines.map((line) => line.split(column)));
	},
	/** PIVOT(data, row field, column field or "", value field, "sum"): a summary table. Fields are header names or column numbers. */
	PIVOT: (args, ctx) => {
		const grid = trimmed(gridOf(args[0], ctx));
		if (grid.length < 2) return E.VALUE;
		const head = grid[0].map(toText);
		const field = (arg: Arg | undefined): number | null | CellError => {
			const value = scalar(arg, ctx);
			if (isError(value)) return value;
			if (value === null || value === "" || value === 0) return null;
			if (typeof value === "number") return value >= 1 && value <= head.length ? Math.floor(value) - 1 : E.REF;
			const found = head.findIndex((name) => name.toLowerCase() === String(value).toLowerCase());
			if (found < 0 && /^\d+$/.test(String(value).trim())) return Number(value) >= 1 && Number(value) <= head.length ? Number(value) - 1 : E.REF;
			return found < 0 ? E.REF : found;
		};
		const rowField = field(args[1]);
		const colField = field(args[2]);
		const valueField = field(args[3]);
		if (isError(rowField)) return rowField;
		if (isError(colField)) return colField;
		if (isError(valueField)) return valueField;
		if (rowField === null) return E.VALUE;
		const agg = (args.length > 4 ? text(args[4], ctx) : "sum").toLowerCase();
		if (!["sum", "count", "avg", "average", "min", "max"].includes(agg)) return E.VALUE;
		if (valueField === null && agg !== "count") return E.VALUE;
		const data = grid.slice(1).filter((line) => !blank(line));
		const label = (value: V) => (value === null || value === "" ? "(blank)" : toText(value));
		const rowKeys = [...new Map(data.map((line) => [label(line[rowField]).toLowerCase(), line[rowField]])).values()].sort(compareValues);
		const colKeys = colField === null ? [null as V] : [...new Map(data.map((line) => [label(line[colField]).toLowerCase(), line[colField]])).values()].sort(compareValues);
		const cell = (rowKey: V | undefined, colKey: V | undefined): V => {
			const picked = data.filter((line) => (rowKey === undefined || label(line[rowField]).toLowerCase() === label(rowKey).toLowerCase()) && (colKey === undefined || colField === null || label(line[colField]).toLowerCase() === label(colKey).toLowerCase()));
			if (agg === "count") return picked.length;
			const values = picked.map((line) => line[valueField!]).filter((value): value is number => typeof value === "number");
			if (!values.length) return null;
			if (agg === "sum") return values.reduce((a, b) => a + b, 0);
			if (agg === "min") return Math.min(...values);
			if (agg === "max") return Math.max(...values);
			return values.reduce((a, b) => a + b, 0) / values.length;
		};
		const title = valueField === null ? "Count" : `${agg === "average" ? "avg" : agg} of ${head[valueField]}`;
		const out: V[][] = [[colField === null ? head[rowField] : head[rowField], ...(colField === null ? [title] : [...colKeys.map(label), "Total"])]];
		for (const rowKey of rowKeys) out.push([label(rowKey), ...(colField === null ? [cell(rowKey, undefined)] : [...colKeys.map((colKey) => cell(rowKey, colKey)), cell(rowKey, undefined)])]);
		out.push(["Total", ...(colField === null ? [cell(undefined, undefined)] : [...colKeys.map((colKey) => cell(undefined, colKey)), cell(undefined, undefined)])]);
		return Rng.of(out);
	},
	ROW: (args, ctx) => (args[0] instanceof Rng ? args[0].r1 + 1 : ctx.row + 1),
	COLUMN: (args, ctx) => (args[0] instanceof Rng ? args[0].c1 + 1 : ctx.col + 1),
	ROWS: (args) => (args[0] instanceof Rng ? args[0].rows : 1),
	COLUMNS: (args) => (args[0] instanceof Rng ? args[0].cols : 1),
	CONCAT: (args, ctx) => { const parts = everyValue(args, ctx); return parts.find(isError) ?? parts.map(toText).join(""); },
	CONCATENATE: (args, ctx) => { const parts = everyValue(args, ctx); return parts.find(isError) ?? parts.map(toText).join(""); },
	TEXTJOIN: (args, ctx) => {
		const delimiter = text(args[0], ctx);
		const skip = toBool(scalar(args[1], ctx));
		if (isError(skip)) return skip;
		const parts = everyValue(args.slice(2), ctx);
		return parts.find(isError) ?? parts.filter((part) => !skip || (part !== null && part !== "")).map(toText).join(delimiter);
	},
	LEFT: (args, ctx) => { const count = args.length > 1 ? num(args[1], ctx) : 1; return isError(count) ? count : count < 0 ? E.VALUE : text(args[0], ctx).slice(0, Math.floor(count)); },
	RIGHT: (args, ctx) => { const count = args.length > 1 ? num(args[1], ctx) : 1; const value = text(args[0], ctx); return isError(count) ? count : count < 0 ? E.VALUE : count === 0 ? "" : value.slice(-Math.floor(count)); },
	MID: (args, ctx) => {
		const start = num(args[1], ctx);
		const count = num(args[2], ctx);
		if (isError(start)) return start;
		if (isError(count)) return count;
		return start < 1 || count < 0 ? E.VALUE : text(args[0], ctx).substr(Math.floor(start) - 1, Math.floor(count));
	},
	LEN: (args, ctx) => text(args[0], ctx).length,
	LOWER: (args, ctx) => text(args[0], ctx).toLowerCase(),
	UPPER: (args, ctx) => text(args[0], ctx).toUpperCase(),
	PROPER: (args, ctx) => text(args[0], ctx).toLowerCase().replace(/(^|[^a-z])([a-z])/g, (_all, lead: string, letter: string) => lead + letter.toUpperCase()),
	TRIM: (args, ctx) => text(args[0], ctx).trim().replace(/\s+/g, " "),
	SUBSTITUTE: (args, ctx) => {
		const source = text(args[0], ctx);
		const from = text(args[1], ctx);
		return from === "" ? source : source.split(from).join(text(args[2], ctx));
	},
	FIND: (args, ctx) => { const at = text(args[1], ctx).indexOf(text(args[0], ctx)); return at < 0 ? E.VALUE : at + 1; },
	SEARCH: (args, ctx) => { const at = text(args[1], ctx).toLowerCase().indexOf(text(args[0], ctx).toLowerCase()); return at < 0 ? E.VALUE : at + 1; },
	REPT: (args, ctx) => { const count = num(args[1], ctx); return isError(count) ? count : count < 0 || count > 10_000 ? E.VALUE : text(args[0], ctx).repeat(Math.floor(count)); },
	VALUE: (args, ctx) => toNumber(scalar(args[0], ctx)),
	TEXT: (args, ctx) => { const value = num(args[0], ctx); return isError(value) ? value : textFunction(value, text(args[1], ctx)); },
	DATE: (args, ctx) => {
		const y = num(args[0], ctx);
		const m = num(args[1], ctx);
		const d = num(args[2], ctx);
		if (isError(y)) return y;
		if (isError(m)) return m;
		if (isError(d)) return d;
		return serialFromDate(Math.floor(y), Math.floor(m), Math.floor(d));
	},
	TODAY: () => todaySerial(),
	NOW: () => todaySerial() + (Date.now() % 86_400_000) / 86_400_000,
	YEAR: (args, ctx) => { const parts = dateParts(args[0], ctx); return isError(parts) ? parts : parts.year; },
	MONTH: (args, ctx) => { const parts = dateParts(args[0], ctx); return isError(parts) ? parts : parts.month; },
	DAY: (args, ctx) => { const parts = dateParts(args[0], ctx); return isError(parts) ? parts : parts.day; },
	WEEKDAY: (args, ctx) => { const parts = dateParts(args[0], ctx); return isError(parts) ? parts : parts.weekday + 1; },
	DAYS: (args, ctx) => { const end = num(args[0], ctx); const start = num(args[1], ctx); return isError(end) ? end : isError(start) ? start : Math.floor(end) - Math.floor(start); },
	EDATE: (args, ctx) => {
		const parts = dateParts(args[0], ctx);
		const months = num(args[1], ctx);
		if (isError(parts)) return parts;
		if (isError(months)) return months;
		const target = parts.month - 1 + Math.floor(months);
		const year = parts.year + Math.floor(target / 12);
		const month = ((target % 12) + 12) % 12 + 1;
		return serialFromDate(year, month, Math.min(parts.day, new Date(Date.UTC(year, month, 0)).getUTCDate()));
	},
	EOMONTH: (args, ctx) => {
		const parts = dateParts(args[0], ctx);
		const months = num(args[1], ctx);
		if (isError(parts)) return parts;
		if (isError(months)) return months;
		const target = parts.month - 1 + Math.floor(months);
		return serialFromDate(parts.year + Math.floor(target / 12), (((target % 12) + 12) % 12) + 2, 0);
	},
};

function roundTo(args: Arg[], ctx: Ctx, round: (value: number, factor: number) => number): V {
	const value = num(args[0], ctx);
	const digits = args.length > 1 ? num(args[1], ctx) : 0;
	if (isError(value)) return value;
	if (isError(digits)) return digits;
	return round(value, Math.pow(10, Math.floor(digits)));
}

function logic(args: Arg[], ctx: Ctx, all: boolean): V {
	let seen = false;
	let result = all;
	for (const value of everyValue(args, ctx)) {
		if (value === null || value === "") continue;
		const flag = toBool(value);
		if (isError(flag)) return flag;
		seen = true;
		result = all ? result && flag : result || flag;
	}
	return seen ? result : E.VALUE;
}

/** Every function name the engine knows, for autocomplete and docs. */
export const FUNCTION_NAMES = [...Object.keys(FUNCTIONS), "IF", "IFERROR", "IFNA", "IFS", "CHOOSE"].sort();
