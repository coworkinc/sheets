import { colIndex, colName, MAX_COLS, MAX_ROWS } from "./address";
import { CellError, E, errorFor } from "./values";

export type RefNode = {
	t: "ref";
	sheet?: string;
	r: number;
	c: number;
	ar: boolean;
	ac: boolean;
	span: [number, number];
};
export type RangeNode = {
	t: "rng";
	sheet?: string;
	r1: number;
	c1: number;
	r2: number;
	c2: number;
	ar1: boolean;
	ac1: boolean;
	ar2: boolean;
	ac2: boolean;
	/** `cell` for A1:B2, `col` for A:B, `row` for 1:3. */
	kind: "cell" | "col" | "row";
	span: [number, number];
};
export type Node =
	| { t: "num"; v: number }
	| { t: "str"; v: string }
	| { t: "bool"; v: boolean }
	| { t: "err"; v: CellError }
	| { t: "empty" }
	| RefNode
	| RangeNode
	| { t: "name"; n: string }
	| { t: "fn"; n: string; args: Node[] }
	| { t: "un"; op: "-" | "+"; x: Node }
	| { t: "pct"; x: Node }
	| { t: "bin"; op: string; a: Node; b: Node };

export class ParseError extends Error {}

const SHEET = "(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!";
const CELL = "\\$?[A-Za-z]{1,3}\\$?\\d+";
const REF = new RegExp(`(?:${SHEET})?(?:(${CELL})(?::(${CELL}))?|(\\$?[A-Za-z]{1,3}):(\\$?[A-Za-z]{1,3})|(\\$?\\d+):(\\$?\\d+))(?![A-Za-z0-9_(])`, "y");
const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENT = /[A-Za-z_][A-Za-z0-9_.]*/y;
const ERROR = /#(?:DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|NULL!|CIRC!|ERROR!)/y;
const OPERATOR = /<>|<=|>=|[-+*/^&=<>%]/y;

function cellParts(text: string) {
	const match = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(text)!;
	return { ac: match[1] === "$", c: colIndex(match[2]), ar: match[3] === "$", r: Number(match[4]) - 1 };
}

function colParts(text: string) {
	return { abs: text.startsWith("$"), c: colIndex(text.replace("$", "")) };
}

type Token = { k: "num" | "str" | "ref" | "id" | "op" | "(" | ")" | "," | "err" | "end"; s: string; node?: Node; from: number; to: number };

function tokenize(source: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < source.length) {
		const char = source[i];
		if (/\s/.test(char)) {
			i += 1;
			continue;
		}
		if (char === '"') {
			let text = "";
			let j = i + 1;
			for (;;) {
				if (j >= source.length) throw new ParseError("Unterminated text");
				if (source[j] === '"') {
					if (source[j + 1] === '"') {
						text += '"';
						j += 2;
						continue;
					}
					break;
				}
				text += source[j];
				j += 1;
			}
			tokens.push({ k: "str", s: text, from: i, to: j + 1 });
			i = j + 1;
			continue;
		}
		if (char === "#") {
			ERROR.lastIndex = i;
			const hit = ERROR.exec(source);
			if (!hit) throw new ParseError("Unknown error value");
			tokens.push({ k: "err", s: hit[0], from: i, to: i + hit[0].length });
			i += hit[0].length;
			continue;
		}
		if (/[A-Za-z_$'\d]/.test(char) || char === ".") {
			REF.lastIndex = i;
			const hit = REF.exec(source);
			if (hit) {
				const sheet = hit[1] !== undefined ? hit[1].replace(/''/g, "'") : hit[2];
				const span: [number, number] = [i, i + hit[0].length];
				let node: Node;
				if (hit[3]) {
					const first = cellParts(hit[3]);
					if (hit[4]) {
						const second = cellParts(hit[4]);
						node = { t: "rng", sheet, r1: first.r, c1: first.c, r2: second.r, c2: second.c, ar1: first.ar, ac1: first.ac, ar2: second.ar, ac2: second.ac, kind: "cell", span };
					} else node = { t: "ref", sheet, ...first, span };
				} else if (hit[5]) {
					const first = colParts(hit[5]);
					const second = colParts(hit[6]);
					node = { t: "rng", sheet, r1: 0, c1: first.c, r2: MAX_ROWS - 1, c2: second.c, ar1: true, ac1: first.abs, ar2: true, ac2: second.abs, kind: "col", span };
				} else {
					const first = { abs: hit[7].startsWith("$"), r: Number(hit[7].replace("$", "")) - 1 };
					const second = { abs: hit[8].startsWith("$"), r: Number(hit[8].replace("$", "")) - 1 };
					node = { t: "rng", sheet, r1: first.r, c1: 0, r2: second.r, c2: MAX_COLS - 1, ar1: first.abs, ac1: true, ar2: second.abs, ac2: true, kind: "row", span };
				}
				tokens.push({ k: "ref", s: hit[0], node, from: span[0], to: span[1] });
				i = span[1];
				continue;
			}
		}
		if (/[\d.]/.test(char)) {
			NUMBER.lastIndex = i;
			const hit = NUMBER.exec(source);
			if (!hit) throw new ParseError("Unexpected character");
			tokens.push({ k: "num", s: hit[0], from: i, to: i + hit[0].length });
			i += hit[0].length;
			continue;
		}
		if (/[A-Za-z_]/.test(char)) {
			IDENT.lastIndex = i;
			const hit = IDENT.exec(source)!;
			tokens.push({ k: "id", s: hit[0], from: i, to: i + hit[0].length });
			i += hit[0].length;
			continue;
		}
		if (char === "(" || char === ")" || char === ",") {
			tokens.push({ k: char, s: char, from: i, to: i + 1 });
			i += 1;
			continue;
		}
		if (char === ";") {
			tokens.push({ k: ",", s: ",", from: i, to: i + 1 });
			i += 1;
			continue;
		}
		OPERATOR.lastIndex = i;
		const hit = OPERATOR.exec(source);
		if (!hit) throw new ParseError("Unexpected character " + char);
		tokens.push({ k: "op", s: hit[0], from: i, to: i + hit[0].length });
		i += hit[0].length;
	}
	tokens.push({ k: "end", s: "", from: source.length, to: source.length });
	return tokens;
}

const BINARY: Record<string, [number, boolean]> = {
	"=": [1, false], "<>": [1, false], "<": [1, false], ">": [1, false], "<=": [1, false], ">=": [1, false],
	"&": [2, false], "+": [3, false], "-": [3, false], "*": [4, false], "/": [4, false], "^": [5, true],
};

/** Parses the text after the leading "=". Throws ParseError for malformed input. */
export function parseFormula(source: string): Node {
	const tokens = tokenize(source);
	let at = 0;
	const peek = () => tokens[at];
	const take = () => tokens[at++];

	function primary(): Node {
		const token = take();
		switch (token.k) {
			case "num": return { t: "num", v: Number(token.s) };
			case "str": return { t: "str", v: token.s };
			case "err": return { t: "err", v: errorFor(token.s) ?? E.SYNTAX };
			case "ref": return token.node!;
			case "(": {
				const inner = expression(0);
				if (take().k !== ")") throw new ParseError("Missing )");
				return inner;
			}
			case "op":
				if (token.s === "-" || token.s === "+") return { t: "un", op: token.s, x: expression(6) };
				throw new ParseError("Unexpected " + token.s);
			case "id": {
				if (peek().k === "(") {
					take();
					const args: Node[] = [];
					if (peek().k === ")") take();
					else {
						for (;;) {
							const next = peek();
							args.push(next.k === "," || next.k === ")" ? { t: "empty" } : expression(0));
							const separator = take();
							if (separator.k === ")") break;
							if (separator.k !== ",") throw new ParseError("Expected , or )");
						}
					}
					return { t: "fn", n: token.s.toUpperCase(), args };
				}
				const upper = token.s.toUpperCase();
				if (upper === "TRUE") return { t: "bool", v: true };
				if (upper === "FALSE") return { t: "bool", v: false };
				return { t: "name", n: token.s };
			}
			default:
				throw new ParseError("Unexpected end");
		}
	}

	function expression(min: number): Node {
		let left = primary();
		for (;;) {
			const token = peek();
			if (token.k === "op" && token.s === "%") {
				take();
				left = { t: "pct", x: left };
				continue;
			}
			const info = token.k === "op" ? BINARY[token.s] : undefined;
			if (!info || info[0] < min) return left;
			take();
			const right = expression(info[1] ? info[0] : info[0] + 1);
			left = { t: "bin", op: token.s, a: left, b: right };
		}
	}

	const result = expression(0);
	if (peek().k !== "end") throw new ParseError("Unexpected " + peek().s);
	return result;
}

const sheetText = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : "'" + name.replace(/'/g, "''") + "'");
const cellText = (r: number, c: number, ar: boolean, ac: boolean) => (ac ? "$" : "") + colName(c) + (ar ? "$" : "") + (r + 1);

export function refText(node: RefNode | RangeNode): string {
	const prefix = node.sheet !== undefined ? sheetText(node.sheet) + "!" : "";
	if (node.t === "ref") return prefix + cellText(node.r, node.c, node.ar, node.ac);
	if (node.kind === "col") return prefix + (node.ac1 ? "$" : "") + colName(node.c1) + ":" + (node.ac2 ? "$" : "") + colName(node.c2);
	if (node.kind === "row") return prefix + (node.ar1 ? "$" : "") + (node.r1 + 1) + ":" + (node.ar2 ? "$" : "") + (node.r2 + 1);
	return prefix + cellText(node.r1, node.c1, node.ar1, node.ac1) + ":" + cellText(node.r2, node.c2, node.ar2, node.ac2);
}

/** Collects the reference nodes of a parsed formula. */
export function collectRefs(node: Node, into: (RefNode | RangeNode)[] = []) {
	if (node.t === "ref" || node.t === "rng") into.push(node);
	else if (node.t === "fn") node.args.forEach((arg) => collectRefs(arg, into));
	else if (node.t === "un" || node.t === "pct") collectRefs(node.x, into);
	else if (node.t === "bin") {
		collectRefs(node.a, into);
		collectRefs(node.b, into);
	}
	return into;
}

/**
 * Rewrites the references of a formula (text starting with "="). `change` gets each reference and returns its
 * replacement, `null` for a reference that no longer exists (written as #REF!), or the same node to keep it.
 * Returns the original text when nothing changed or the formula does not parse.
 */
export function rewriteFormula(formula: string, change: (node: RefNode | RangeNode) => RefNode | RangeNode | null): string {
	let tree: Node;
	try {
		tree = parseFormula(formula.slice(1));
	} catch {
		return formula;
	}
	const refs = collectRefs(tree).sort((a, b) => b.span[0] - a.span[0]);
	let text = formula.slice(1);
	let changed = false;
	for (const node of refs) {
		const next = change(node);
		const replacement = next === null ? "#REF!" : refText(next);
		if (replacement !== text.slice(node.span[0], node.span[1])) {
			text = text.slice(0, node.span[0]) + replacement + text.slice(node.span[1]);
			changed = true;
		}
	}
	return changed ? "=" + text : formula;
}

/** Moves relative references, as when a formula is copied `dr` rows and `dc` columns away. */
export function shiftFormula(formula: string, dr: number, dc: number): string {
	if (!formula.startsWith("=") || (dr === 0 && dc === 0)) return formula;
	return rewriteFormula(formula, (node) => {
		const move = (value: number, absolute: boolean, delta: number) => (absolute ? value : value + delta);
		if (node.t === "ref") {
			const r = move(node.r, node.ar, dr);
			const c = move(node.c, node.ac, dc);
			return r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS ? null : { ...node, r, c };
		}
		const r1 = move(node.r1, node.ar1, dr);
		const r2 = move(node.r2, node.ar2, dr);
		const c1 = move(node.c1, node.ac1, dc);
		const c2 = move(node.c2, node.ac2, dc);
		return r1 < 0 || c1 < 0 || r2 >= MAX_ROWS || c2 >= MAX_COLS ? null : { ...node, r1, r2, c1, c2 };
	});
}
