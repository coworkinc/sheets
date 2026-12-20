import { MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import { FUNCTION_NAMES } from "../engine/functions";
import { parseFormula, rewriteFormula, type RangeNode, type RefNode } from "../engine/parser";
import type { AxisGroup, CellShift, NamedFunction, SheetAxis } from "./workbook-features-types";
import type { TabMeta } from "./types";

export const MAX_GROUPS = 40;
export const MAX_FLOATING_IMAGES = 12;
export const MAX_IMAGE_SOURCE = 24_000;
export const MAX_NAMED_FUNCTIONS = 50;

export const groupKey = (axis: SheetAxis) => axis === "r" ? "rowGroups" : "columnGroups";
export const axisLimit = (axis: SheetAxis) => axis === "r" ? MAX_ROWS : MAX_COLS;
export const axisGroups = (tab: TabMeta, axis: SheetAxis): AxisGroup[] => tab[groupKey(axis)] ?? [];

export function replaceById<T extends { id: string }>(items: T[], id: string, item: T | null) {
	const index = items.findIndex((entry) => entry.id === id);
	if (index < 0) return item ? [...items, item] : items;
	const next = items.slice();
	if (item) next[index] = item;
	else next.splice(index, 1);
	return next;
}

export function shiftArea(op: CellShift): Rect {
	return op.axis === "r" ? { ...op.rect, r2: MAX_ROWS - 1 } : { ...op.rect, c2: MAX_COLS - 1 };
}

export function imageSource(raw: string) {
	const value = raw.trim();
	if (!value || value.length > MAX_IMAGE_SOURCE) return null;
	if (/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)) return value;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
	} catch {
		return null;
	}
}

export function functionIdentifier(name: string) {
	return /^[A-Z_][A-Z0-9_]{0,49}$/.test(name) && !/^[A-Z]{1,3}\d+$/.test(name) && name !== "TRUE" && name !== "FALSE";
}

export function namedFunctionIssue(name: string, definition: NamedFunction) {
	if (!functionIdentifier(name) || FUNCTION_NAMES.includes(name)) return "Choose a function name that is different from built-in functions and cell addresses.";
	if (definition.args.length > 20 || definition.args.some((arg) => !functionIdentifier(arg)) || new Set(definition.args).size !== definition.args.length) return "Use up to 20 distinct parameter names that are not cell addresses.";
	if (!definition.formula.startsWith("=") || definition.formula.length > 4000) return "Enter a formula starting with an equals sign.";
	try {
		parseFormula(definition.formula.slice(1));
	} catch {
		return "Enter a valid formula.";
	}
	return null;
}

/** Named functions hold workbook references fixed at definition time. */
export function qualifyNamedFormula(formula: string, sheet: string) {
	return rewriteFormula(formula, (node) => node.t === "ref"
		? { ...node, sheet: node.sheet ?? sheet, ar: true, ac: true }
		: { ...node, sheet: node.sheet ?? sheet, ar1: true, ar2: true, ac1: true, ac2: true });
}

export function rewriteNamedDefinitions(definitions: Record<string, NamedFunction> | undefined, rewrite: (node: RefNode | RangeNode) => RefNode | RangeNode | null) {
	const next: { name: string; before: NamedFunction; after: NamedFunction }[] = [];
	for (const [name, definition] of Object.entries(definitions ?? {})) {
		const formula = rewriteFormula(definition.formula, rewrite);
		if (formula !== definition.formula) next.push({ name, before: definition, after: { ...definition, formula } });
	}
	return next;
}
