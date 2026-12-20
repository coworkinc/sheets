import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./load.mjs";

const m = await load("engine", `
export * from "./model/state";
export * from "./model/ops";
export * from "./model/edit";
export * from "./engine/address";
export * from "./engine/values";
export * from "./engine/parser";
`);

function sheet(cells) {
	const state = m.blankState();
	const tab = state.doc.tabs[0].id;
	m.applyOps(state, Object.entries(cells).map(([ref, text]) => { const x = /^([A-Z]+)(\d+)$/.exec(ref); return m.typeOp(tab, Number(x[2]) - 1, m.colIndex(x[1]), text, undefined); }));
	const { calc } = m.createEngine(state);
	const at = (ref) => { const x = /^([A-Z]+)(\d+)$/.exec(ref); return calc.get(tab, Number(x[2]) - 1, m.colIndex(x[1])); };
	return { state, tab, calc, at };
}

test("arithmetic and references", () => {
	const s = sheet({ A1: "2", A2: "3", A3: "=A1*A2+1", A4: "=SUM(A1:A3)" });
	assert.equal(s.at("A3"), 7);
	assert.equal(s.at("A4"), 12);
});

test("lookup and conditional sums", () => {
	const s = sheet({ A1: "a", B1: "1", A2: "b", B2: "2", A3: "a", B3: "5", D1: '=SUMIF(A1:A3,"a",B1:B3)', D2: '=VLOOKUP("b",A1:B3,2,FALSE)', D3: '=COUNTIFS(A1:A3,"a",B1:B3,">1")' });
	assert.equal(s.at("D1"), 6);
	assert.equal(s.at("D2"), 2);
	assert.equal(s.at("D3"), 1);
});

test("cycles give an error, not a hang", () => {
	const s = sheet({ A1: "=B1", B1: "=A1" });
	assert.ok(String(s.at("A1")).startsWith("#") || typeof s.at("A1") === "object");
});

test("insert row rewrites formulas, inverse restores", () => {
	const s = sheet({ A1: "1", A2: "2", A3: "=A1+A2" });
	const before = JSON.stringify([...s.state.data.get(s.tab)]);
	const result = m.applyOps(s.state, [{ k: "ins", tab: s.tab, axis: "r", at: 0, n: 1 }]);
	assert.equal(s.state.data.get(s.tab).get(m.cellId(3, 0)).i, "=A2+A3");
	m.applyOps(s.state, result.inverse);
	assert.equal(JSON.stringify([...s.state.data.get(s.tab)]), before);
});

test("stale set is reported as a conflict on the server", () => {
	const s = sheet({ A1: "x" });
	const result = m.applyOps(s.state, [{ k: "set", tab: s.tab, r: 0, c: 0, p: { i: "y" }, prev: "other" }], { checkPrev: true });
	assert.equal(result.conflicts.length, 1);
	assert.equal(s.state.data.get(s.tab).get(0).i, "x");
});

test("sort keeps rows together", () => {
	const s = sheet({ A1: "3", B1: "c", A2: "1", B2: "a", A3: "2", B3: "b" });
	const ops = m.sortOps(s.tab, { r1: 0, c1: 0, r2: 2, c2: 1 }, 0, false, s.state.data.get(s.tab), s.calc, false);
	m.applyOps(s.state, ops);
	const { calc } = m.createEngine(s.state);
	assert.deepEqual([0, 1, 2].map((r) => calc.get(s.tab, r, 1)), ["a", "b", "c"]);
});
