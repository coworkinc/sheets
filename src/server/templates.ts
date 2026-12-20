import { cellId, colIndex } from "../engine/address";
import { typeOp } from "../model/edit";
import { applyOps, emptyState } from "../model/ops";
import { blankState, newId } from "../model/state";
import type { Op, State, Style } from "../model/types";

type Template = "blank" | "quotes" | "invoices" | "leads" | "budget";

function filled(name: string, cells: Record<string, string>, tweak?: (state: State, tab: string) => Op[]): State {
	const state = blankState();
	const tab = state.doc.tabs[0];
	tab.name = name;
	const ops: Op[] = Object.entries(cells).map(([ref, text]) => {
		const match = /^([A-Z]+)(\d+)$/.exec(ref)!;
		return typeOp(tab.id, Number(match[2]) - 1, colIndex(match[1]), text, undefined);
	});
	if (tweak) ops.push(...tweak(state, tab.id));
	applyOps(state, ops);
	return state;
}

const bold: Style = { b: 1 };
const header = (tab: string, row: number, from: number, to: number): Op[] => Array.from({ length: to - from + 1 }, (_, j) => ({ k: "set", tab, r: row, c: from + j, p: { s: bold } }) as Op);

/** Starting workbooks. Formulas are ordinary cells a person can read and change. */
export function templateState(kind: Template): State {
	switch (kind) {
		case "quotes": {
			const cells: Record<string, string> = { A1: "Quantity", B1: "200", A3: "Supplier", B3: "Quote #", C3: "Unit price", D3: "Shipping", E3: "Currency", F3: "Total" };
			for (let row = 4; row <= 12; row += 1) cells["F" + row] = `=IF(COUNT(C${row},D${row},$B$1)=3,C${row}*$B$1+D${row},"")`;
			cells.A14 = "Lowest total";
			cells.B14 = '=IF(COUNT(F4:F12)=0,"",MIN(F4:F12))';
			return filled("Quotes", cells, (_state, tab) => [...header(tab, 2, 0, 5), { k: "set", tab, r: 0, c: 0, p: { s: bold } }, { k: "set", tab, r: 13, c: 0, p: { s: bold } }, ...Array.from({ length: 9 }, (_, i) => ({ k: "set", tab, r: 3 + i, c: 2, p: { n: "number" } }) as Op), ...Array.from({ length: 9 }, (_, i) => ({ k: "set", tab, r: 3 + i, c: 3, p: { n: "number" } }) as Op), ...Array.from({ length: 9 }, (_, i) => ({ k: "set", tab, r: 3 + i, c: 5, p: { n: "number" } }) as Op)]);
		}
		case "invoices": {
			const cells: Record<string, string> = { A1: "Item", B1: "Quantity", C1: "Unit price", D1: "Amount" };
			for (let row = 2; row <= 11; row += 1) cells["D" + row] = `=IF(COUNT(B${row},C${row})=2,B${row}*C${row},"")`;
			cells.C13 = "Subtotal";
			cells.D13 = "=SUM(D2:D11)";
			cells.C14 = "Tax rate";
			cells.D14 = "8%";
			cells.C15 = "Total";
			cells.D15 = "=D13*(1+D14)";
			return filled("Invoice", cells, (_s, tab) => [...header(tab, 0, 0, 3), ...Array.from({ length: 10 }, (_, i) => ({ k: "set", tab, r: 1 + i, c: 2, p: { n: "number" } }) as Op), ...[12, 14].map((r) => ({ k: "set", tab, r, c: 3, p: { n: "number" } }) as Op), { k: "set", tab, r: 14, c: 2, p: { s: bold } }, { k: "set", tab, r: 14, c: 3, p: { s: bold } }]);
		}
		case "leads": {
			const cells: Record<string, string> = { A1: "Name", B1: "Company", C1: "Email", D1: "Status", E1: "Last contact", F1: "Value" };
			cells.A13 = "Open value";
			cells.F13 = '=SUMIFS(F2:F11,D2:D11,"<>Won",D2:D11,"<>Lost")';
			return filled("Leads", cells, (_s, tab) => [...header(tab, 0, 0, 5), { k: "set", tab, r: 12, c: 0, p: { s: bold } }, ...Array.from({ length: 10 }, (_, i) => ({ k: "set", tab, r: 1 + i, c: 5, p: { n: "currency" } }) as Op), { k: "set", tab, r: 12, c: 5, p: { n: "currency" } }, { k: "tabMeta", id: tab, patch: { valid: [{ id: newId("v"), rect: { r1: 1, c1: 3, r2: 100, c2: 3 }, kind: "list", items: ["New", "Contacted", "Meeting", "Proposal", "Won", "Lost"] }], cond: [{ id: newId("k"), rect: { r1: 1, c1: 3, r2: 100, c2: 3 }, rule: "eq", a: "Won", bg: "success" }, { id: newId("k"), rect: { r1: 1, c1: 3, r2: 100, c2: 3 }, rule: "eq", a: "Lost", bg: "danger" }] } }]);
		}
		case "budget": {
			const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
			const cells: Record<string, string> = { A1: "Category", H1: "Total" };
			months.forEach((month, i) => (cells[String.fromCharCode(66 + i) + "1"] = month));
			["Rent", "Salaries", "Software", "Marketing", "Travel", "Other"].forEach((name, i) => {
				cells["A" + (i + 2)] = name;
				cells["H" + (i + 2)] = `=SUM(B${i + 2}:G${i + 2})`;
			});
			cells.A9 = "Total";
			"BCDEFGH".split("").forEach((letter) => (cells[letter + "9"] = `=SUM(${letter}2:${letter}8)`));
			return filled("Budget", cells, (_s, tab) => [...header(tab, 0, 0, 7), ...header(tab, 8, 0, 7), ...Array.from({ length: 8 }, (_, i) => Array.from({ length: 7 }, (_, j) => ({ k: "set", tab, r: 1 + i, c: 1 + j, p: { n: "number" } }) as Op)).flat()]);
		}
		default:
			return blankState();
	}
}

/** A workbook whose first tab holds `rows` (typed input), for imports. */
export function stateFromRows(rows: string[][], tabName = "Sheet1"): State {
	const state = emptyState();
	const tab = { id: newId("t"), name: tabName.replace(/[\\/?*[\]:']/g, " ").slice(0, 31) || "Sheet1" };
	state.doc.tabs.push(tab);
	state.data.set(tab.id, new Map());
	const cells = state.data.get(tab.id)!;
	const ops: Op[] = [];
	rows.forEach((row, r) => row.forEach((text, c) => {
		if (text !== "") ops.push(typeOp(tab.id, r, c, text, cells.get(cellId(r, c))));
	}));
	applyOps(state, ops);
	return state;
}
