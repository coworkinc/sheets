import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./load.mjs";

const m = await load("workbook-features", `
export * from "./engine/address";
export * from "./model/locks";
export * from "./model/ops";
export * from "./model/state";
export * from "./model/workbook-features";
export * from "./ui/grid-group-utils";
export { columnOffsets } from "./ui/grid-utils";
export { rowOffsets } from "./ui/grid-rows-utils";
export { op } from "./server/schema";
`);

const position = (r, c) => ({ r1: r, r2: r, c1: c, c2: c });
const put = (tab, r, c, i) => ({ k: "set", tab, r, c, p: { i } });

test("cell shifts move only selected lanes and update references on other sheets", () => {
	const state = m.blankState();
	const tab = state.doc.tabs[0].id;
	const other = m.newTab("Summary");
	m.applyOps(state, [{ k: "tabAdd", meta: other, index: 1 }, put(tab, 0, 0, "8"), put(tab, 1, 0, "9"), put(tab, 0, 1, "=A1+1"), put(other.id, 0, 0, "=Sheet1!$A$1")]);
	const request = m.op.parse({ k: "shift", tab, axis: "c", rect: position(0, 0), deleting: false });
	const undo = m.applyOps(state, [request]).inverse;
	assert.equal(state.data.get(tab).get(m.cellId(0, 2)).i, "=B1+1");
	assert.equal(state.data.get(tab).get(m.cellId(1, 0)).i, "9");
	assert.equal(state.data.get(other.id).get(0).i, "=Sheet1!$B$1");
	const redo = m.applyOps(state, undo).inverse;
	assert.equal(state.data.get(tab).get(0).i, "8");
	assert.equal(state.data.get(other.id).get(0).i, "=Sheet1!$A$1");
	m.applyOps(state, redo);
	assert.equal(m.createEngine(state).calc.get(tab, 0, 2), 9);
});

test("deleting cells keeps notes and images in undo and honors protected ranges", () => {
	const state = m.blankState();
	const tab = state.doc.tabs[0];
	const image = { src: "https://example.test/photo.png", alt: "Diagram" };
	tab.locks = [{ id: "range", rect: position(3, 1) }];
	m.applyOps(state, [{ k: "set", tab: tab.id, r: 0, c: 1, p: { image, note: "Sample" } }, put(tab.id, 1, 1, "4")]);
	const request = { k: "shift", tab: tab.id, axis: "r", rect: position(0, 1), deleting: true };
	assert.match(m.lockViolation(state.doc, [request]), /protected/);
	const result = m.applyOps(state, [request]);
	assert.equal(state.data.get(tab.id).get(m.cellId(0, 1)).i, "4");
	m.applyOps(state, result.inverse);
	assert.deepEqual(state.data.get(tab.id).get(m.cellId(0, 1)), { image, note: "Sample" });
});

test("collapsed groups change row heights and column widths without moving cells", () => {
	const state = m.blankState();
	const tab = state.doc.tabs[0];
	const changes = [
		{ k: "axisGroup", tab: tab.id, axis: "r", id: "rows", group: { id: "rows", start: 1, end: 2, collapsed: true } },
		{ k: "axisGroup", tab: tab.id, axis: "c", id: "cols", group: { id: "cols", start: 1, end: 2, collapsed: true } },
	];
	for (const change of changes) m.applyOps(state, [m.op.parse(change)]);
	assert.deepEqual(m.rowOffsets(4, null, undefined, m.collapsedAxis(tab, "r")), [0, 20, 20, 20, 40]);
	assert.deepEqual(m.columnOffsets(undefined, {}, m.collapsedAxis(tab, "c")).slice(0, 5), [0, 100, 100, 100, 200]);
	assert.equal(m.nearestUngrouped(1, 1, 4, m.collapsedAxis(tab, "c")), 3);
	const result = m.applyOps(state, [{ k: "ins", tab: tab.id, axis: "r", at: 0, n: 1 }]);
	assert.deepEqual([...m.collapsedAxis(tab, "r")], [2, 3]);
	m.applyOps(state, result.inverse);
	assert.deepEqual([...m.collapsedAxis(tab, "r")], [1, 2]);
});

test("named functions evaluate ranges, fixed references, spill results and circular calls", () => {
	const state = m.blankState();
	const tab = state.doc.tabs[0].id;
	const define = (name, args, formula) => m.op.parse({ k: "namedFunction", name, definition: { args, formula } });
	m.applyOps(state, [
		put(tab, 0, 0, "3"), put(tab, 1, 0, "4"), put(tab, 0, 4, "2"),
		define("TOTAL_COST", ["PRICES"], m.qualifyNamedFormula("=SUM(PRICES)*E1", "Sheet1")),
		define("SERIES", ["SIZE"], "=SEQUENCE(SIZE)"),
		define("LOOP_FN", [], "=LOOP_FN()"),
		put(tab, 0, 1, "=TOTAL_COST(A1:A2)"), put(tab, 0, 2, "=SERIES(3)"), put(tab, 0, 3, "=LOOP_FN()"),
	]);
	const { calc } = m.createEngine(state);
	assert.equal(calc.get(tab, 0, 1), 14);
	assert.equal(calc.get(tab, 2, 2), 3);
	assert.equal(String(calc.get(tab, 0, 3)), "#CIRC!");
	assert.throws(() => m.applyOps(state, [define("SUM", [], "=3")]), /built-in/);
});

test("floating images can be repositioned and undone", () => {
	const state = m.blankState();
	const tab = state.doc.tabs[0];
	const original = { id: "image", src: "https://example.test/photo.png", alt: "Diagram", at: { r: 2, c: 1 }, width: 240, height: 160 };
	m.applyOps(state, [m.op.parse({ k: "floatingImage", tab: tab.id, id: original.id, image: original })]);
	const result = m.applyOps(state, [{ k: "floatingImage", tab: tab.id, id: original.id, image: { ...original, at: { r: 4, c: 3 } } }]);
	assert.deepEqual(tab.images[0].at, { r: 4, c: 3 });
	m.applyOps(state, result.inverse);
	assert.deepEqual(tab.images, [original]);
});
