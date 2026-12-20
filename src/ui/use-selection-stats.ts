import { useEffect, useMemo, useState } from "react";
import { cellCol, cellRow, inRect } from "../engine/address";
import { rectOfSel, type Sel } from "./grid-utils";
import type { SelectionStatsRequest, SelectionStatsResult } from "./selection-stats-types";
import type { WorkbookApi } from "./use-workbook";

const FRAME_BUDGET_MS = 4;

export function useSelectionStats(wb: WorkbookApi, tabId: string, selection: Sel) {
	const cells = wb.state?.data.get(tabId);
	const calc = wb.engine?.calc;
	const { version } = wb;
	const request = useMemo<SelectionStatsRequest>(() => ({ tabId, area: rectOfSel(selection), cells, calc, version }), [tabId, selection, cells, calc, version]);
	const [result, setResult] = useState<SelectionStatsResult | null>(null);

	useEffect(() => {
		const { area, cells, calc, tabId } = request;
		if (!cells?.size || !calc || (area.r1 === area.r2 && area.c1 === area.c2)) return;
		const keys = cells.keys();
		let sum = 0;
		let count = 0;
		let frame: number;

		const readBatch = () => {
			const deadline = performance.now() + FRAME_BUDGET_MS;
			let scanned = 0;
			for (let key = keys.next(); !key.done; key = keys.next()) {
				const r = cellRow(key.value);
				const c = cellCol(key.value);
				const selected = inRect(area, r, c);
				if (selected) {
					const value = calc.get(tabId, r, c);
					if (typeof value === "number") {
						sum += value;
						count += 1;
					}
				}
				scanned += 1;
				if ((selected || scanned % 128 === 0) && performance.now() >= deadline) {
					frame = requestAnimationFrame(readBatch);
					return;
				}
			}
			setResult({ request, sum, count });
		};

		frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(readBatch);
		});
		return () => cancelAnimationFrame(frame);
	}, [request]);

	return result?.request === request ? result : null;
}
