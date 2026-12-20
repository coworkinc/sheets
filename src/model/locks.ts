import { inRect } from "../engine/address";
import { overlaps } from "./formatting";
import type { Doc, Op } from "./types";
import { shiftArea } from "./workbook-features";

/**
 * Why the owner alone could make these changes, or null when anyone who can edit may. A protected range holds its
 * cells fixed: no edits inside it, no rows or columns inserted or deleted at or before it, and no change to the protection itself.
 */
export function lockViolation(doc: Doc, ops: Op[]): string | null {
	const tabs = new Map(doc.tabs.map((tab) => [tab.id, tab]));
	for (const op of ops) {
		if (op.k === "set") {
			const locks = tabs.get(op.tab)?.locks;
			if (locks?.some((lock) => inRect(lock.rect, op.r, op.c))) return "This cell is in a protected range. Only the owner can change it.";
		} else if (op.k === "ins" || op.k === "del") {
			const locks = tabs.get(op.tab)?.locks;
			if (locks?.some((lock) => op.at <= (op.axis === "r" ? lock.rect.r2 : lock.rect.c2))) return "A protected range is in the way. Only the owner can insert or delete here.";
		} else if (op.k === "shift") {
			if (tabs.get(op.tab)?.locks?.some((lock) => overlaps(lock.rect, shiftArea(op)))) return "A protected range is in the path of the shift.";
		} else if (op.k === "floatingImage") {
			const tab = tabs.get(op.tab);
			const original = tab?.images?.find((image) => image.id === op.id)?.at;
			const next = op.image?.at;
			if (tab?.locks?.some(({ rect }) => (original && inRect(rect, original.r, original.c)) || (next && inRect(rect, next.r, next.c)))) return "This image is in a protected range.";
		} else if (op.k === "drawing") {
			const tab = tabs.get(op.tab);
			const original = tab?.drawings?.find((drawing) => drawing.id === op.id)?.at;
			const next = op.drawing?.at;
			if (tab?.locks?.some(({ rect }) => (original && inRect(rect, original.r, original.c)) || (next && inRect(rect, next.r, next.c)))) return "This drawing is in a protected range.";
		} else if (op.k === "tabDel") {
			if (tabs.get(op.id)?.locks?.length) return "This tab has protected ranges. Only the owner can delete it.";
		} else if (op.k === "tabMeta") {
			if ("locks" in op.patch) return "Only the owner can change protected ranges.";
			if ("style" in op.patch && tabs.get(op.id)?.locks?.length) return "This cell is in a protected range. Only the owner can change it.";
		}
	}
	return null;
}
