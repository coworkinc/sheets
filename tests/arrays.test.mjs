import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./load.mjs";

const m = await load("arrays", `
export * from "./model/state";
export * from "./model/ops";
export * from "./model/edit";
export * from "./engine/address";
`);

function sheet(cells) {
	const state = m.blankState();
	const tab = state.doc.tabs[0].id;
	const put = (map) => m.applyOps(state, Object.entries(map).map(([ref, text]) => { const x = /^([A-Z]+)(\d+)$/.exec(ref); return m.typeOp(tab, Number(x[2]) - 1, m.colIndex(x[1]), text, state.data.get(tab).get(m.cellId(Number(x[2]) - 1, m.colIndex(x[1])))); }));
	put(cells);
	const engine = m.createEngine(state);
	const at = (ref) => { const x = /^([A-Z]+)(\d+)$/.exec(ref); return engine.calc.get(tab, Number(x[2]) - 1, m.colIndex(x[1])); };
	const edit = (map) => { const result = put(map); for (const [t, r, c] of result.changed) engine.host.grow(t, r, c); engine.calc.invalidate(result.changed); };
	return { at, edit };
}

test("SEQUENCE spills down and across", () => {
	const s = sheet({ A1: "=SEQUENCE(3,2)" });
	assert.deepEqual(["A1", "B1", "A2", "B2", "A3", "B3"].map(s.at), [1, 2, 3, 4, 5, 6]);
});

test("FILTER with a comparison", () => {
	const s = sheet({ A1: "1", A2: "5", A3: "9", B1: "=FILTER(A1:A3,A1:A3>2)" });
	assert.deepEqual([s.at("B1"), s.at("B2"), s.at("B3")], [5, 9, null]);
});

test("SORT and UNIQUE", () => {
	const s = sheet({ A1: "c", A2: "a", A3: "c", A4: "b", C1: "=SORT(UNIQUE(A1:A4))" });
	assert.deepEqual(["C1", "C2", "C3", "C4"].map(s.at), ["a", "b", "c", null]);
});

test("a filled cell blocks the spill", () => {
	const s = sheet({ A1: "=SEQUENCE(3)", A2: "x" });
	assert.equal(String(s.at("A1")), "#SPILL!");
});

test("aggregate over a spill, and edits recalculate it", () => {
	const s = sheet({ A1: "1", A2: "2", A3: "3", C1: "=FILTER(A1:A3,A1:A3>1)", E1: "=SUM(C1:C3)" });
	assert.equal(s.at("E1"), 5);
	s.edit({ A1: "10" });
	assert.equal(s.at("E1"), 15);
	s.edit({ A2: "0" });
	assert.equal(s.at("E1"), 13);
});

test("deleting an array formula frees its cells", () => {
	const s = sheet({ A1: "=SEQUENCE(3)", C1: "=A3+0" });
	assert.equal(s.at("C1"), 3);
	s.edit({ A1: "" });
	assert.equal(s.at("C1"), 0);
});

test("a new array formula updates cells that read its area", () => {
	const s = sheet({ C1: "=A2*2" });
	assert.equal(s.at("C1"), 0);
	s.edit({ A1: "=SEQUENCE(3,1,5)" });
	assert.equal(s.at("C1"), 12);
});

test("PIVOT totals by row and column", () => {
	const s = sheet({ A1: "Region", B1: "Qtr", C1: "Sales", A2: "N", B2: "Q1", C2: "10", A3: "N", B3: "Q2", C3: "5", A4: "S", B4: "Q1", C4: "7", E1: '=PIVOT(A1:C4,"Region","Qtr","Sales","sum")' });
	assert.deepEqual(["E1", "F1", "G1", "H1"].map(s.at), ["Region", "Q1", "Q2", "Total"]);
	assert.deepEqual(["E2", "F2", "G2", "H2"].map(s.at), ["N", 10, 5, 15]);
	assert.deepEqual(["E3", "F3", "G3", "H3"].map(s.at), ["S", 7, null, 7]);
	assert.deepEqual(["E4", "F4", "G4", "H4"].map(s.at), ["Total", 17, 5, 22]);
});

test("operators work over blocks", () => {
	const s = sheet({ A1: "1", A2: "2", A3: "3", C1: "=A1:A3*10" });
	assert.deepEqual(["C1", "C2", "C3"].map(s.at), [10, 20, 30]);
});
