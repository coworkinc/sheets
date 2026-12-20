import { typeOp } from "../model/edit";
import { nextTabName, newTab } from "../model/state";
import type { Op, State } from "../model/types";

/** Operations that add a tab holding CSV rows. Cells are typed as if entered by hand. */
export function stateFromCsv(state: State, rows: string[][], name: string): Op[] {
	const tab = newTab(nextTabName(state.doc, name));
	let candidate = name;
	let n = 2;
	while (state.doc.tabs.some((item) => item.name.toLowerCase() === candidate.toLowerCase())) candidate = name.slice(0, 26) + " " + n++;
	tab.name = candidate;
	const ops: Op[] = [{ k: "tabAdd", meta: tab, index: state.doc.tabs.length }];
	rows.forEach((row, r) => row.forEach((text, c) => {
		if (text !== "") ops.push(typeOp(tab.id, r, c, text, undefined));
	}));
	return ops;
}
