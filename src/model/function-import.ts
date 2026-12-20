import { collectRefs, parseFormula, rewriteFormula, type Node } from "../engine/parser";
import { MAX_NAMED_FUNCTIONS, namedFunctionIssue } from "./workbook-features";
import type { FunctionImportEntry } from "./function-import-types";
import type { NamedFunction } from "./workbook-features-types";

export function namedFunctionEqual(left: NamedFunction | null, right: NamedFunction | null) {
	if (!left || !right) return left === right;
	return left.formula === right.formula && (left.description ?? "") === (right.description ?? "")
		&& left.args.length === right.args.length && left.args.every((arg, index) => arg === right.args[index]);
}

function visitFormula(node: Node, calls: Set<string>) {
	switch (node.t) {
		case "fn":
			calls.add(node.n.toUpperCase());
			node.args.forEach((arg) => visitFormula(arg, calls));
			break;
		case "bin": visitFormula(node.a, calls); visitFormula(node.b, calls); break;
		case "un":
		case "pct": visitFormula(node.x, calls); break;
	}
}

export function functionImportPlan(source: Record<string, NamedFunction>, selected: string[], existing: Record<string, NamedFunction>, targetTabs: string[], sheetMap: Record<string, string>) {
	const visited = new Set<string>();
	const tabs = new Map(targetTabs.map((name) => [name.toLowerCase(), name]));
	const missingSheets = new Set<string>();
	const entries: FunctionImportEntry[] = [];
	const add = (name: string) => {
		if (visited.has(name) || !Object.hasOwn(source, name)) return;
		visited.add(name);
		const definition = source[name];
		const issue = namedFunctionIssue(name, definition);
		if (issue) throw new Error(`${name} ${issue}`);
		const tree = parseFormula(definition.formula.slice(1));
		const calls = new Set<string>();
		visitFormula(tree, calls);
		calls.forEach(add);
		for (const { sheet } of collectRefs(tree)) {
			if (sheet && !tabs.has(sheet.toLowerCase())) missingSheets.add(sheet);
		}
		const formula = rewriteFormula(definition.formula, (ref) => {
			if (!ref.sheet) return ref;
			const sheet = tabs.get(ref.sheet.toLowerCase()) ?? (Object.hasOwn(sheetMap, ref.sheet) ? sheetMap[ref.sheet] : undefined);
			return sheet ? { ...ref, sheet } : ref;
		});
		const next = { ...definition, formula };
		const previous = Object.hasOwn(existing, name) ? existing[name] : null;
		if (!namedFunctionEqual(next, previous)) entries.push({ name, definition: next, previous });
	};
	selected.forEach(add);
	return {
		entries, dependencies: [...visited].filter((name) => !selected.includes(name)),
		missingSheets: [...missingSheets], exceedsLimit: Object.keys(existing).length + entries.filter(({ previous }) => !previous).length > MAX_NAMED_FUNCTIONS,
	};
}
