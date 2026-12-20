import { MAX_COLS, MAX_ROWS, normalize } from "../engine/address";
import { parseFormula } from "../engine/parser";
import type { Doc, TabMeta } from "../model/types";
import type { NamedRangeDestination } from "./formula-bar-types";

export function namedRangeDestinations(doc: Doc, activeTab: TabMeta): NamedRangeDestination[] {
	const destinations: NamedRangeDestination[] = [];
	for (const [name, reference] of Object.entries(doc.names)) {
		try {
			const node = parseFormula(reference);
			if (node.t !== "ref" && node.t !== "rng") continue;
			const sheetName = node.sheet?.toLowerCase();
			const tab = sheetName === undefined ? activeTab : doc.tabs.find((item) => item.name.toLowerCase() === sheetName);
			if (!tab || (tab.hidden && tab.id !== activeTab.id)) continue;
			const rect = node.t === "ref"
				? { r1: node.r, c1: node.c, r2: node.r, c2: node.c }
				: normalize(node);
			if (rect.r1 < 0 || rect.c1 < 0 || rect.r2 >= MAX_ROWS || rect.c2 >= MAX_COLS) continue;
			destinations.push({ name, tabId: tab.id, selection: { a: { r: rect.r1, c: rect.c1 }, f: { r: rect.r2, c: rect.c2 } } });
		} catch {
			// A stored name can point to a reference that no longer exists.
		}
	}
	return destinations;
}
