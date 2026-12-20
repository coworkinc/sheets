import { useMemo } from "react";
import { cellCol, cellRow } from "../engine/address";
import type { Pos } from "./grid-utils";
import type { SheetFindMatchOptions } from "./sheet-find-types";

export function useSheetFindMatches({ wb, tabId, query, enabled = true, matchCase = false, formulas = false, rows }: SheetFindMatchOptions) {
	const cells = wb.state?.data.get(tabId);
	const calc = wb.engine?.calc;
	const version = wb.version;
	return useMemo(() => {
		const matches: Pos[] = [];
		if (!enabled || !query || !cells) return matches;
		const needle = matchCase ? query : query.toLowerCase();
		const visibleRows = rows ? new Set(rows) : null;
		for (const [id, cell] of cells) {
			if (cell.i === undefined) continue;
			const r = cellRow(id);
			if (visibleRows && !visibleRows.has(r)) continue;
			const c = cellCol(id);
			const text = formulas || !cell.i.startsWith("=") ? cell.i : String(calc?.get(tabId, r, c) ?? "");
			if ((matchCase ? text : text.toLowerCase()).includes(needle)) matches.push({ r, c });
		}
		return matches.sort((a, b) => a.r - b.r || a.c - b.c);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- The workbook updates the cell map and calculator in place.
	}, [calc, cells, enabled, formulas, matchCase, query, rows, tabId, version]);
}
