import { cellId, MAX_COLS, MAX_ROWS, type Rect } from "./address";
import { FUNCTIONS, type Ctx } from "./functions";
import { parseFormula, ParseError, type Node, type RangeNode, type RefNode } from "./parser";
import { parseInput } from "./input";
import { compareValues, E, isError, Rng, toBool, toNumber, toText, type V } from "./values";
import type { NamedFunction } from "../model/workbook-features-types";

/** What the engine needs to know about the workbook. */
export type Host = {
	/** The id of the tab with this name (any case), or undefined. */
	tabId(name: string): string | undefined;
	/** The text typed into a cell. */
	input(tab: string, row: number, col: number): string | undefined;
	names(): Record<string, string>;
	namedFunction?(name: string): NamedFunction | undefined;
	hasImage?(tab: string, row: number, col: number): boolean;
	/** Rows and columns that hold anything. */
	extent(tab: string): { rows: number; cols: number };
	/** Widens what counts as used, for a result that spills. */
	grow?(tab: string, row: number, col: number): void;
	/** `[row, col]` of the formulas of a tab that can return several values. */
	arrayCells?(tab: string): [number, number][];
	/** Called for each changed cell; true when it now holds an array formula. */
	touched?(tab: string, row: number, col: number): boolean;
};

type Frame = { key: string; tab: string; row: number; col: number; points: string[]; ranges: { tab: string; rect: Rect }[] };
type Result = V | Rng;

const LAZY = new Set(["IF", "IFERROR", "IFNA", "IFS", "CHOOSE"]);

/** Evaluates formulas with a cache, and re-evaluates only the cells a change can reach. */
export class Calc {
	private cache = new Map<string, V>();
	private trees = new Map<string, Node | ParseError>();
	private visiting = new Set<string>();
	private frame: Frame | null = null;
	private pointDeps = new Map<string, Set<string>>();
	private rangeDeps = new Map<string, { rect: Rect; owner: string }[]>();
	private owned = new Map<string, Frame>();
	private nameTrees = new Map<string, Node | null>();
	private runningFunctions = new Set<string>();
	private namedCallsRemaining = 1024;
	/** Values of cells filled by an array formula, and where each such formula's block lies. */
	private spills = new Map<string, V>();
	private anchors = new Map<string, { tab: string; rect: Rect; spilled: boolean }>();

	constructor(private host: Host) {}

	reset() {
		this.cache.clear();
		this.pointDeps.clear();
		this.rangeDeps.clear();
		this.owned.clear();
		this.nameTrees.clear();
		this.visiting.clear();
		this.spills.clear();
		this.anchors.clear();
	}

	private key(tab: string, row: number, col: number) {
		return tab + "|" + cellId(row, col);
	}

	/** The computed value of one cell. */
	get(tab: string, row: number, col: number): V {
		if (row < 0 || col < 0 || row >= MAX_ROWS || col >= MAX_COLS) return E.REF;
		const key = this.key(tab, row, col);
		this.frame?.points.push(key);
		if (this.cache.has(key)) return this.cache.get(key)!;
		const input = this.host.input(tab, row, col);
		if (input === undefined || input === "") {
			if (this.host.hasImage?.(tab, row, col)) return null;
			this.ensureArrays(tab);
			return this.spills.get(key) ?? null;
		}
		const parsed = parseInput(input);
		if (parsed.formula === null) {
			this.cache.set(key, parsed.value);
			return parsed.value;
		}
		if (this.visiting.has(key)) return E.CIRC;
		this.visiting.add(key);
		const frame: Frame = { key, tab, row, col, points: [], ranges: [] };
		const outer = this.frame;
		if (!outer && !this.runningFunctions.size) this.namedCallsRemaining = 1024;
		this.frame = frame;
		let value: V;
		let block: V[][] | null = null;
		try {
			const result = this.runResult(parsed.formula, tab);
			if (result instanceof Rng && (result.grid || result.rows * result.cols > 1)) {
				block = this.grid(result);
				value = block[0]?.[0] ?? null;
			} else value = this.scalar(result);
		} catch {
			value = E.VALUE;
		} finally {
			this.frame = outer;
			this.visiting.delete(key);
		}
		this.unlink(key);
		this.owned.set(key, frame);
		for (const point of frame.points) {
			let owners = this.pointDeps.get(point);
			if (!owners) this.pointDeps.set(point, (owners = new Set()));
			owners.add(key);
		}
		for (const range of frame.ranges) {
			const list = this.rangeDeps.get(range.tab) ?? [];
			list.push({ rect: range.rect, owner: key });
			this.rangeDeps.set(range.tab, list);
		}
		this.unspill(key);
		if (block && (block.length > 1 || (block[0]?.length ?? 0) > 1)) value = this.spill(key, tab, row, col, block, value);
		this.cache.set(key, value);
		return value;
	}

	/** Reads a result into plain rows of values. */
	private grid(result: Rng): V[][] {
		if (result.grid) return result.grid;
		const { rows, cols } = this.span(result);
		const out: V[][] = [];
		for (let i = 0; i < Math.max(1, result.rows === 1 ? 1 : rows); i += 1) {
			const line: V[] = [];
			for (let j = 0; j < Math.max(1, result.cols === 1 ? 1 : cols); j += 1) line.push(this.at(result, i, j));
			out.push(line);
		}
		return out;
	}

	/** Puts a block under its formula, unless something is in the way. */
	private spill(key: string, tab: string, row: number, col: number, block: V[][], first: V): V {
		const rows = block.length;
		const cols = Math.max(...block.map((line) => line.length));
		const rect = { r1: row, c1: col, r2: row + rows - 1, c2: col + cols - 1 };
		if (rect.r2 >= MAX_ROWS || rect.c2 >= MAX_COLS) {
			this.anchors.set(key, { tab, rect, spilled: false });
			return E.SPILL;
		}
		for (let i = 0; i < rows; i += 1) {
			for (let j = 0; j < cols; j += 1) {
				if ((i || j) && ((this.host.input(tab, row + i, col + j) ?? "") !== "" || this.host.hasImage?.(tab, row + i, col + j))) {
					this.anchors.set(key, { tab, rect, spilled: false });
					return E.SPILL;
				}
			}
		}
		this.anchors.set(key, { tab, rect, spilled: true });
		for (let i = 0; i < rows; i += 1) {
			for (let j = 0; j < cols; j += 1) if (i || j) this.spills.set(this.key(tab, row + i, col + j), block[i]?.[j] ?? null);
		}
		this.host.grow?.(tab, rect.r2, rect.c2);
		return first;
	}

	private unspill(key: string) {
		const old = this.anchors.get(key);
		if (!old) return;
		if (old.spilled) {
			for (let r = old.rect.r1; r <= old.rect.r2; r += 1) for (let c = old.rect.c1; c <= old.rect.c2; c += 1) this.spills.delete(this.key(old.tab, r, c));
		}
		this.anchors.delete(key);
	}

	/** Makes sure every array formula of a tab has run, so cells it fills can be read. */
	private ensureArrays(tab: string) {
		for (const [row, col] of this.host.arrayCells?.(tab) ?? []) {
			const key = this.key(tab, row, col);
			if (!this.cache.has(key) && !this.visiting.has(key)) this.get(tab, row, col);
		}
	}

	private unlink(key: string) {
		const old = this.owned.get(key);
		if (!old) return;
		for (const point of old.points) this.pointDeps.get(point)?.delete(key);
		for (const range of old.ranges) {
			const list = this.rangeDeps.get(range.tab);
			if (list) this.rangeDeps.set(range.tab, list.filter((entry) => entry.owner !== key));
		}
		this.owned.delete(key);
	}

	/** Forgets what depends on changed cells. `cells` are `[tab, row, col]`. Returns the keys that were cleared. */
	invalidate(cells: [string, number, number][]): string[] {
		const cleared: string[] = [];
		let everything = false;
		for (const [tab, row, col] of cells) {
			if (this.host.touched?.(tab, row, col) && !this.anchors.has(this.key(tab, row, col))) everything = true;
		}
		if (everything) {
			const all = [...this.cache.keys()];
			this.reset();
			return all;
		}
		const queue = cells.map(([tab, row, col]) => ({ key: this.key(tab, row, col), tab, row, col }));
		for (const [tab, row, col] of cells) {
			for (const [anchor, block] of this.anchors) {
				if (block.tab === tab && row >= block.rect.r1 && row <= block.rect.r2 && col >= block.rect.c1 && col <= block.rect.c2) queue.push({ key: anchor, tab, row: block.rect.r1, col: block.rect.c1 });
			}
		}
		const seen = new Set<string>();
		while (queue.length) {
			const { key, tab, row, col } = queue.pop()!;
			if (seen.has(key)) continue;
			seen.add(key);
			this.cache.delete(key);
			cleared.push(key);
			const block = this.anchors.get(key);
			if (block?.spilled) {
				for (let r = block.rect.r1; r <= block.rect.r2; r += 1) for (let c = block.rect.c1; c <= block.rect.c2; c += 1) if (r !== block.rect.r1 || c !== block.rect.c1) queue.push({ key: this.key(block.tab, r, c), tab: block.tab, row: r, col: c });
			}
			const owners = new Set(this.pointDeps.get(key));
			for (const entry of this.rangeDeps.get(tab) ?? []) {
				if (row >= entry.rect.r1 && row <= entry.rect.r2 && col >= entry.rect.c1 && col <= entry.rect.c2) owners.add(entry.owner);
			}
			for (const owner of owners) {
				if (seen.has(owner)) continue;
				const frame = this.owned.get(owner);
				if (frame) queue.push({ key: owner, tab: frame.tab, row: frame.row, col: frame.col });
			}
		}
		for (const key of cleared) {
			this.unlink(key);
			this.unspill(key);
		}
		return cleared;
	}

	/** Evaluates formula text (without "=") as if typed in a cell of `tab`. Used for what-if questions. */
	evaluate(formula: string, tab: string): V {
		const outer = this.frame;
		const previousBudget = this.namedCallsRemaining;
		this.namedCallsRemaining = 1024;
		this.frame = null;
		try {
			return this.run(formula, tab);
		} catch {
			return E.VALUE;
		} finally {
			this.frame = outer;
			this.namedCallsRemaining = previousBudget;
		}
	}

	private run(formula: string, tab: string): V {
		return this.scalar(this.runResult(formula, tab));
	}

	private runResult(formula: string, tab: string): Result {
		let tree = this.trees.get(formula);
		if (tree === undefined) {
			try {
				tree = parseFormula(formula);
			} catch (error) {
				tree = error instanceof ParseError ? error : new ParseError("Invalid formula");
			}
			this.trees.set(formula, tree);
		}
		if (tree instanceof ParseError) return E.SYNTAX;
		return this.ev(tree, tab);
	}

	/** One value from a result: a single-cell range counts as its cell, a larger one is an error. */
	scalar(result: Result): V {
		if (!(result instanceof Rng)) return result;
		if (result.grid) return result.grid[0]?.[0] ?? null;
		if (result.rows === 1 && result.cols === 1) return this.get(result.tab, result.r1, result.c1);
		return E.VALUE;
	}

	/** Rows and columns of the range that can hold data, relative to its corner. */
	span(range: Rng) {
		if (range.grid) return { rows: range.rows, cols: range.cols };
		this.ensureArrays(range.tab);
		const extent = this.host.extent(range.tab);
		return { rows: Math.max(0, Math.min(range.rows, extent.rows - range.r1)), cols: Math.max(0, Math.min(range.cols, extent.cols - range.c1)) };
	}

	/** The values of the cells of a range that can hold data, row by row. */
	*cells(range: Rng): Generator<V> {
		const { rows, cols } = this.span(range);
		for (let i = 0; i < rows; i += 1) for (let j = 0; j < cols; j += 1) yield this.get(range.tab, range.r1 + i, range.c1 + j);
	}

	at(range: Rng, i: number, j: number): V {
		if (range.grid) return range.grid[i]?.[j] ?? null;
		return this.get(range.tab, range.r1 + i, range.c1 + j);
	}

	private resolveSheet(name: string | undefined, tab: string): string | undefined {
		return name === undefined ? tab : this.host.tabId(name);
	}

	private range(node: RefNode | RangeNode, tab: string): Rng | typeof E.REF {
		const target = this.resolveSheet(node.sheet, tab);
		if (!target) return E.REF;
		const rect = node.t === "ref" ? { r1: node.r, c1: node.c, r2: node.r, c2: node.c } : { r1: Math.min(node.r1, node.r2), c1: Math.min(node.c1, node.c2), r2: Math.max(node.r1, node.r2), c2: Math.max(node.c1, node.c2) };
		if (rect.r1 < 0 || rect.c1 < 0 || rect.r2 >= MAX_ROWS || rect.c2 >= MAX_COLS) return E.REF;
		if (node.t === "rng") this.frame?.ranges.push({ tab: target, rect });
		return new Rng(target, rect.r1, rect.c1, rect.r2, rect.c2);
	}

	private named(name: string, tab: string): Result {
		const names = this.host.names();
		const found = Object.keys(names).find((key) => key.toLowerCase() === name.toLowerCase());
		const text = found === undefined ? undefined : names[found];
		if (!text) return E.NAME;
		let tree = this.nameTrees.get(text);
		if (tree === undefined) {
			try {
				tree = parseFormula(text);
			} catch {
				tree = null;
			}
			this.nameTrees.set(text, tree);
		}
		return tree && (tree.t === "ref" || tree.t === "rng") ? this.ev(tree, tab) : E.NAME;
	}

	private ev(node: Node, tab: string, bindings?: ReadonlyMap<string, Result>): Result {
		switch (node.t) {
			case "num": return node.v;
			case "str": return node.v;
			case "bool": return node.v;
			case "err": return node.v;
			case "empty": return null;
			case "ref":
			case "rng": return this.range(node, tab);
			case "name": return bindings?.has(node.n.toUpperCase()) ? bindings.get(node.n.toUpperCase())! : this.named(node.n, tab);
			case "pct": {
				const value = toNumber(this.scalar(this.ev(node.x, tab, bindings)));
				return isError(value) ? value : value / 100;
			}
			case "un": {
				const value = toNumber(this.scalar(this.ev(node.x, tab, bindings)));
				return isError(value) ? value : node.op === "-" ? -value : value;
			}
			case "bin": {
				const a = this.ev(node.a, tab, bindings);
				const b = this.ev(node.b, tab, bindings);
				if ((a instanceof Rng && (a.grid || a.rows * a.cols > 1)) || (b instanceof Rng && (b.grid || b.rows * b.cols > 1))) return this.broadcast(node.op, a, b);
				return this.binary(node.op, this.scalar(a), this.scalar(b));
			}
			case "fn": return this.call(node.n, node.args, tab, bindings);
		}
	}

	/** An operator over blocks works cell by cell; a single row, column or value stretches to fit. */
	private broadcast(op: string, a: Result, b: Result): Result {
		const left = a instanceof Rng ? this.grid(a) : [[a]];
		const right = b instanceof Rng ? this.grid(b) : [[b]];
		const rows = Math.max(left.length, right.length);
		const cols = Math.max(left[0]?.length ?? 1, right[0]?.length ?? 1);
		const pick = (grid: V[][], i: number, j: number): V => {
			const line = grid.length === 1 ? grid[0] : grid[i];
			if (!line) return E.NA;
			return line.length === 1 ? line[0] : j < line.length ? line[j] : E.NA;
		};
		const out: V[][] = [];
		for (let i = 0; i < rows; i += 1) {
			const line: V[] = [];
			for (let j = 0; j < cols; j += 1) line.push(this.binary(op, pick(left, i, j), pick(right, i, j)));
			out.push(line);
		}
		return Rng.of(out);
	}

	private binary(op: string, a: V, b: V): V {
		if (isError(a)) return a;
		if (isError(b)) return b;
		if (op === "&") return toText(a) + toText(b);
		if (["=", "<>", "<", ">", "<=", ">="].includes(op)) {
			const order = compareValues(a, b);
			return op === "=" ? order === 0 : op === "<>" ? order !== 0 : op === "<" ? order < 0 : op === ">" ? order > 0 : op === "<=" ? order <= 0 : order >= 0;
		}
		const x = toNumber(a);
		const y = toNumber(b);
		if (isError(x)) return x;
		if (isError(y)) return y;
		switch (op) {
			case "+": return x + y;
			case "-": return x - y;
			case "*": return x * y;
			case "/": return y === 0 ? E.DIV0 : x / y;
			default: {
				const power = Math.pow(x, y);
				return Number.isFinite(power) ? power : E.NUM;
			}
		}
	}

	private call(name: string, args: Node[], tab: string, bindings?: ReadonlyMap<string, Result>): Result {
		if (LAZY.has(name)) return this.lazy(name, args, tab, bindings);
		const fn = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
		if (!fn) return this.callNamed(name, args, tab, bindings);
		const values = args.map((arg) => this.ev(arg, tab, bindings));
		const context: Ctx = { calc: this, tab, row: this.frame?.row ?? 0, col: this.frame?.col ?? 0 };
		return fn(values, context);
	}

	private callNamed(name: string, args: Node[], tab: string, bindings?: ReadonlyMap<string, Result>): Result {
		const definition = this.host.namedFunction?.(name);
		if (!definition) return E.NAME;
		if (args.length !== definition.args.length) return E.VALUE;
		if (this.runningFunctions.has(name) || this.runningFunctions.size >= 32) return E.CIRC;
		if (this.namedCallsRemaining <= 0) return E.NUM;
		this.namedCallsRemaining -= 1;
		const values = args.map((arg) => this.ev(arg, tab, bindings));
		const locals = new Map(definition.args.map((arg, index) => [arg, values[index]]));
		const source = definition.formula.slice(1);
		let tree = this.nameTrees.get(source);
		if (tree === undefined) {
			try { tree = parseFormula(source); } catch { tree = null; }
			this.nameTrees.set(source, tree);
		}
		if (!tree) return E.SYNTAX;
		this.runningFunctions.add(name);
		try {
			return this.ev(tree, tab, locals);
		} finally {
			this.runningFunctions.delete(name);
		}
	}

	private lazy(name: string, args: Node[], tab: string, bindings?: ReadonlyMap<string, Result>): V {
		const value = (index: number): V => (index < args.length ? this.scalar(this.ev(args[index], tab, bindings)) : null);
		switch (name) {
			case "IF": {
				const test = toBool(value(0));
				if (isError(test)) return test;
				if (test) return args.length > 1 ? value(1) : true;
				return args.length > 2 ? value(2) : false;
			}
			case "IFERROR": {
				const first = value(0);
				return isError(first) ? value(1) : first;
			}
			case "IFNA": {
				const first = value(0);
				return first === E.NA ? value(1) : first;
			}
			case "IFS": {
				for (let i = 0; i + 1 < args.length; i += 2) {
					const test = toBool(value(i));
					if (isError(test)) return test;
					if (test) return value(i + 1);
				}
				return E.NA;
			}
			default: {
				const index = toNumber(value(0));
				if (isError(index)) return index;
				const pick = Math.floor(index);
				return pick >= 1 && pick < args.length ? value(pick) : E.VALUE;
			}
		}
	}
}
