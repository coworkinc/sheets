import { cellId, inRect, MAX_COLS, MAX_ROWS, type Rect } from "../engine/address";
import type { Merge } from "../model/types";
import type { GridMenuKind } from "./grid-context-menu-types";
import { selectionBetween, selectionBounds } from "./grid-selection-utils";
import { rectOfSel, single, wholeSheet, type Sel } from "./grid-utils";
import type { ToolbarCommand } from "./toolbar-types";

export function gridMenuKind(area: Rect): GridMenuKind {
	const allRows = area.r1 === 0 && area.r2 === MAX_ROWS - 1;
	const allColumns = area.c1 === 0 && area.c2 === MAX_COLS - 1;
	if (allRows && allColumns) return "sheet";
	if (allColumns) return "r";
	return allRows ? "c" : "cell";
}

export function gridMenuSelection({ col, index, r, c }: { col: number; index: number; r: number; c: number }, selection: Sel, merges: ReadonlyMap<number, Merge>) {
	const area = selectionBounds(rectOfSel(selection), merges);
	const selected = gridMenuKind(area);
	const position = { r, c };
	if (col < 0 && index < 0) return { kind: "sheet" as const, selection: wholeSheet() };
	if (col < 0) return { kind: "r" as const, selection: selected === "r" && inRect(area, r, 0) ? selection : selectionBetween("row", position, position) };
	if (index < 0) return { kind: "c" as const, selection: selected === "c" && inRect(area, 0, c) ? selection : selectionBetween("col", position, position) };
	if (inRect(area, r, c)) return { kind: selected, selection };
	const merge = merges.get(cellId(r, c));
	return { kind: "cell" as const, selection: merge ? single(merge.rect.r1, merge.rect.c1) : single(r, c) };
}

export function gridContextCommands(kind: GridMenuKind, commands: ToolbarCommand[]) {
	const byId = new Map(commands.map((command) => [command.id, command]));
	const get = (...ids: string[]) => ids.flatMap((id) => {
		const command = byId.get(id);
		return command ? [command] : [];
	});
	const cell = kind === "cell";
	const header = kind === "r" || kind === "c";
	const rowActions = ["insert-above", "insert-below", "menu-delete-rows"];
	const columnActions = ["insert-left", "insert-right", "menu-delete-columns"];
	return {
		clipboard: get("cut", "copy", "paste"),
		pasteSpecial: commands.filter((command) => command.id.startsWith("paste-")),
		structure: kind === "r" ? get(...rowActions) : kind === "c" ? get(...columnActions) : get(...(cell ? ["insert-above", "insert-left", "menu-delete-rows", "menu-delete-columns"] : [])),
		insertCells: cell ? get("shift-r-false", "shift-c-false") : [],
		deleteCells: cell ? get("shift-r-true", "shift-c-true") : [],
		clear: get("clear-values"),
		cellActions: cell ? get("link", "comment", "cell-note") : [],
		more: cell
			? get("filter", "merge-all", "unmerge", "conditional", "validation", "protect")
			: header ? get(...(kind === "c" ? ["sort-sheet-asc", "sort-sheet-desc", "filter"] : []), `group-${kind}`, `toggle-group-${kind}`, `ungroup-${kind}`) : [],
	};
}
