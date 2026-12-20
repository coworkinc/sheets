import { axisGroups, axisLimit } from "../model/workbook-features";
import type { SheetAxis } from "../model/workbook-features-types";
import type { TabMeta } from "../model/types";

export function collapsedAxis(tab: TabMeta, axis: SheetAxis, overrides?: Readonly<Record<string, boolean>>) {
	const collapsed = new Set<number>();
	const limit = axisLimit(axis);
	for (const group of axisGroups(tab, axis)) {
		if (!(overrides?.[tab.id + ":" + group.id] ?? group.collapsed)) continue;
		for (let index = group.start; index <= group.end && index < limit; index += 1) collapsed.add(index);
	}
	if (collapsed.size === limit) collapsed.delete(limit - 1);
	return collapsed;
}

export function nearestUngrouped(index: number, direction: number, limit: number, collapsed: ReadonlySet<number>) {
	const start = Math.max(0, Math.min(limit - 1, index));
	if (!collapsed.has(start)) return start;
	const step = direction < 0 ? -1 : 1;
	for (let next = start + step; next >= 0 && next < limit; next += step) if (!collapsed.has(next)) return next;
	for (let next = start - step; next >= 0 && next < limit; next -= step) if (!collapsed.has(next)) return next;
	return start;
}
