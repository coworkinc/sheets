import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./load.mjs";

const m = await load("features", `
export * from "./model/state";
export * from "./model/ops";
export * from "./model/edit";
export * from "./model/locks";
export * from "./model/chart";
export * from "./engine/address";
`);

function book() {
	const state = m.blankState();
	return { state, tab: state.doc.tabs[0].id };
}
const put = (state, tab, map) => m.applyOps(state, Object.entries(map).map(([ref, text]) => { const x = /^([A-Z]+)(\d+)$/.exec(ref); return m.typeOp(tab, Number(x[2]) - 1, m.colIndex(x[1]), text, state.data.get(tab).get(m.cellId(Number(x[2]) - 1, m.colIndex(x[1])))); }));

test("a protected range blocks edits and row changes above it, for non-owners", () => {
	const { state, tab } = book();
	m.applyOps(state, [{ k: "tabMeta", id: tab, patch: { locks: [{ id: "l1", rect: { r1: 2, c1: 1, r2: 4, c2: 3 } }] } }]);
	const edit = (r, c) => [{ k: "set", tab, r, c, p: { i: "x" }, prev: null }];
	assert.ok(m.lockViolation(state.doc, edit(3, 2)));
	assert.equal(m.lockViolation(state.doc, edit(0, 0)), null);
	assert.ok(m.lockViolation(state.doc, [{ k: "ins", tab, axis: "r", at: 1, n: 1 }]));
	assert.equal(m.lockViolation(state.doc, [{ k: "ins", tab, axis: "r", at: 6, n: 1 }]), null);
	assert.ok(m.lockViolation(state.doc, [{ k: "tabMeta", id: tab, patch: { locks: null } }]));
});

test("merges that overlap are refused, and a merge moves with inserted rows", () => {
	const { state, tab } = book();
	m.applyOps(state, [{ k: "tabMeta", id: tab, patch: { merges: [{ id: "a", rect: { r1: 1, c1: 1, r2: 2, c2: 2 } }] } }]);
	assert.throws(() => m.applyOps(state, [{ k: "tabMeta", id: tab, patch: { merges: [{ id: "a", rect: { r1: 1, c1: 1, r2: 2, c2: 2 } }, { id: "b", rect: { r1: 2, c1: 2, r2: 3, c2: 3 } }] } }]), /overlap/i);
	m.applyOps(state, [{ k: "ins", tab, axis: "r", at: 0, n: 2 }]);
	assert.deepEqual(state.doc.tabs[0].merges[0].rect, { r1: 3, c1: 1, r2: 4, c2: 2 });
});

test("chart data: header row and label column, series by column", () => {
	const grid = [["", "2024", "2025"], ["North", 10, 20], ["South", 5, "x"]];
	const read = (r, c) => grid[r]?.[c] ?? null;
	const data = m.chartData({ id: "c", rect: { r1: 0, c1: 0, r2: 2, c2: 2 }, kind: "column", header: true, at: { r: 0, c: 4 }, w: 400, h: 240 }, read);
	assert.deepEqual(data.categories, ["North", "South"]);
	assert.deepEqual(data.series.map((s) => s.name), ["2024", "2025"]);
	assert.deepEqual(data.series[1].values, [20, null]);
	const rows = m.chartData({ id: "c", rect: { r1: 0, c1: 0, r2: 2, c2: 2 }, kind: "line", header: true, byRow: true, at: { r: 0, c: 4 }, w: 400, h: 240 }, read);
	assert.deepEqual(rows.series.map((s) => s.name), ["North", "South"]);
});

test("nice ticks cover the range", () => {
	const ticks = m.niceTicks(0, 87);
	assert.equal(ticks[0], 0);
	assert.ok(ticks[ticks.length - 1] >= 87);
	assert.ok(ticks.length <= 12);
});

test("histogram bins count every value, and a chart reads them as one series", () => {
	const bins = m.histogramBins([1, 1, 2, 10]);
	assert.equal(bins.counts.reduce((sum, count) => sum + count, 0), 4);
	assert.equal(bins.categories.length, bins.counts.length);
	const data = m.chartData({ id: "c", rect: { r1: 0, c1: 0, r2: 3, c2: 0 }, kind: "histogram", header: false, at: { r: 0, c: 2 }, w: 400, h: 240 }, (r) => [1, 2, 2, 9][r]);
	assert.equal(data.series[0].name, "Count");
	assert.equal(data.series[0].values.reduce((sum, count) => sum + count, 0), 4);
});

test("100% stacked domain is 0 to 100, and a negative value keeps the raw scale", () => {
	const data = { categories: ["a", "b"], series: [{ name: "A", values: [1, 3] }, { name: "B", values: [3, 1] }], xs: [] };
	const percent = m.chartDomain({ kind: "column", stacked: true, percent: true }, data);
	assert.equal(percent.percent, true);
	assert.equal(percent.low, 0);
	assert.equal(percent.high, 100);
	const mixed = m.chartDomain({ kind: "column", stacked: true, percent: true }, { ...data, series: [{ name: "A", values: [-1] }, { name: "B", values: [2] }] });
	assert.equal(mixed.percent, false);
	assert.ok(mixed.low < 0);
});

test("axis minimum and maximum stay on the ends of the scale", () => {
	const domain = m.chartDomain({ kind: "line", yMin: 0, yMax: 50 }, { categories: ["a"], series: [{ name: "A", values: [10] }], xs: [] });
	assert.equal(domain.ticks[0], 0);
	assert.equal(domain.ticks.at(-1), 50);
	const saved = m.chartOptions({ id: "c", rect: { r1: 0, c1: 0, r2: 1, c2: 1 }, kind: "line", header: true, at: { r: 0, c: 3 }, w: 400, h: 240, stacked: false, legend: "bottom", grid: true, smooth: true, yMin: 0 });
	assert.equal(saved.smooth, true);
	assert.equal(saved.stacked, undefined);
	assert.equal(saved.legend, undefined);
	assert.equal(saved.grid, undefined);
	assert.equal(saved.yMin, 0);
});

test("smooth and stepped lines are SVG paths", () => {
	assert.match(m.smoothPath([[0, 0], [10, 10], [20, 0]]), /^M0 0 C/);
	assert.match(m.steppedPath([[0, 1], [4, 3]]), /H4 V3/);
});

test("formatting the whole sheet is one style, not a cell for every row", () => {
	const { state, tab } = book();
	put(state, tab, { A1: "Hello", B1: "12" });
	const meta = state.doc.tabs[0];
	const cells = state.data.get(tab);
	m.applyOps(state, [{ k: "set", tab, r: 0, c: 1, p: { s: { b: 1, fs: 12 } } }]);
	const rect = { r1: 0, c1: 0, r2: m.MAX_ROWS - 1, c2: m.MAX_COLS - 1 };
	const ops = m.selectionStyleOps(meta, rect, cells, (style) => ({ ...style, fs: 18 }));
	assert.equal(ops.length, 2);
	assert.equal(ops[0].k, "tabMeta");
	assert.equal(ops[0].patch.style.fs, 18);
	assert.equal(ops[1].k, "set");
	m.applyOps(state, ops);
	assert.equal(m.mergedStyle(state.doc.tabs[0].style, cells.get(m.cellId(0, 0))?.s).fs, 18);
	assert.equal(cells.get(m.cellId(0, 1)).s.b, 1);
	assert.equal(m.mergedStyle(state.doc.tabs[0].style, cells.get(m.cellId(0, 1)).s).fs, 18);
	const one = m.selectionStyleOps(state.doc.tabs[0], { r1: 2, c1: 2, r2: 2, c2: 2 }, cells, (style) => ({ ...style, fs: 14 }));
	assert.equal(one.length, 1);
	assert.equal(one[0].k, "set");
});

test("pivot formula with a quoted sheet name and column numbers", () => {
	const { state, tab } = book();
	m.applyOps(state, [{ k: "tabMeta", id: tab, patch: { name: "Q1 data" } }]);
	put(state, tab, { A1: "Region", B1: "Sales", A2: "N", B2: "10", A3: "S", B3: "5", A4: "N", B4: "7", D1: `=PIVOT('Q1 data'!A1:B4,1,"",2,"sum")` });
	const engine = m.createEngine(state);
	const at = (r, c) => engine.calc.get(tab, r, c);
	assert.equal(at(0, 3), "Region");
	const cells = [at(1, 3), at(1, 4), at(2, 3), at(2, 4), at(3, 3), at(3, 4)];
	assert.deepEqual(cells, ["N", 17, "S", 5, "Total", 22]);
});
