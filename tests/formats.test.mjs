import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => new Uint8Array(readFileSync(join(here, "fixtures", name)));

const m = await load("formats", `
export * from "./formats/index";
export { readXlsx } from "./formats/xlsx";
export { readXls } from "./formats/xls";
export { writeZip, readZip } from "./formats/zip";
export * from "./model/state";
export * from "./engine/address";
export * from "./engine/values";
`);

/** The shown value of every non-empty cell of a tab, by A1 name. */
function dump(state, tabIndex = 0) {
	const { calc } = m.createEngine(state);
	const tab = state.doc.tabs[tabIndex];
	const out = {};
	for (const [id] of state.data.get(tab.id)) out[m.a1(m.cellRow(id), m.cellCol(id))] = calc.get(tab.id, m.cellRow(id), m.cellCol(id));
	return out;
}

test("xlsx from openpyxl: values, formulas, text that looks like a formula, merges, widths, panes", async () => {
	const result = await m.importFile(fixture("sample.xlsx"), "sample.xlsx");
	assert.equal(result.kind, "xlsx");
	assert.deepEqual(result.state.doc.tabs.map((tab) => tab.name), ["Sales", "Notes"]);
	const sales = dump(result.state, 0);
	assert.equal(sales.A1, "Item");
	assert.equal(sales.B2, 3);
	assert.equal(sales.D2, 4.5);
	assert.equal(sales.A3, "Pear & <co>");
	assert.equal(sales.A4, "=not a formula");
	assert.equal(sales.D4, 13.5);
	assert.equal(typeof sales.E2, "number");
	assert.equal(sales.F2, true);
	const tab = result.state.doc.tabs[0];
	assert.deepEqual(tab.merges.map((merge) => merge.rect), [{ r1: 5, c1: 0, r2: 5, c2: 2 }]);
	assert.equal(tab.frozenR, 1);
	assert.ok(tab.colW["0"] > 150);
	assert.equal(result.state.data.get(tab.id).get(m.cellId(0, 0)).s.b, 1);
	assert.equal(result.state.data.get(tab.id).get(m.cellId(1, 4)).n, "date");
	assert.equal(result.state.data.get(tab.id).get(m.cellId(1, 1)).n, "percent");
	const notes = dump(result.state, 1);
	assert.equal(notes.A1, 'héllo ☃ "quoted"');
	assert.equal(notes.A2, 1234567.891);
});

test("xls from xlwt: strings across records, dates, merges, booleans", async () => {
	const result = await m.importFile(fixture("sample.xls"), "sample.xls");
	assert.equal(result.kind, "xls");
	assert.deepEqual(result.state.doc.tabs.map((tab) => tab.name), ["Sales", "Notes", "Many"]);
	const sales = dump(result.state, 0);
	assert.equal(sales.A1, "Item");
	assert.equal(sales.A2, "Apple");
	assert.equal(sales.D2, 4.5);
	assert.equal(sales.D3, 9);
	assert.equal(sales.A4.length, 310);
	assert.equal(sales.B4, true);
	assert.equal(result.state.data.get(result.state.doc.tabs[0].id).get(m.cellId(1, 4)).n, "date");
	assert.equal(m.serialFromDate(2024, 3, 5), sales.E2);
	assert.deepEqual(result.state.doc.tabs[0].merges.map((merge) => merge.rect), [{ r1: 5, c1: 0, r2: 5, c2: 2 }]);
	const notes = dump(result.state, 1);
	assert.equal(notes.A1, "héllo ☃");
	assert.equal(notes.A2, -12345.678);
	const many = dump(result.state, 2);
	assert.equal(many.A1, "row 0 " + "abcdefghij".repeat(5));
	assert.equal(many.A900, "row 899 " + "abcdefghij".repeat(5));
	assert.equal(many.B900, 899);
});

test("our xlsx export reads back the same", async () => {
	const source = (await m.importFile(fixture("sample.xlsx"), "sample.xlsx")).state;
	const { calc } = m.createEngine(source);
	const bytes = await m.writeXlsx(source, calc);
	const again = (await m.importFile(bytes, "again.xlsx")).state;
	assert.deepEqual(dump(again, 0), dump(source, 0));
	assert.deepEqual(dump(again, 1), dump(source, 1));
	assert.deepEqual(again.doc.tabs[0].merges.map((merge) => merge.rect), source.doc.tabs[0].merges.map((merge) => merge.rect));
	assert.equal(again.doc.tabs[0].frozenR, 1);
});

test("csv and tsv", async () => {
	const csv = await m.importFile(new TextEncoder().encode('a,b\n1,"x, y"\n"=SUM(A2,1)",3'), "t.csv");
	const cells = dump(csv.state);
	assert.equal(cells.B2, "x, y");
	assert.equal(cells.A3, 2);
	const tsv = await m.importFile(new TextEncoder().encode("a\tb\n1\t2"), "t.tsv");
	assert.equal(dump(tsv.state).B2, 2);
});

test("bad files give clear errors", async () => {
	await assert.rejects(() => m.importFile(new Uint8Array(0), "x.csv"), /empty/);
	await assert.rejects(() => m.importFile(new TextEncoder().encode("<html><body>x</body></html>"), "x.csv"), /web page/);
	await assert.rejects(() => m.importFile(new Uint8Array([0x50, 0x4b, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]), "x.xlsx"), /ZIP|valid/);
});

test("xml with a DTD is refused", async () => {
	const zip = await m.writeZip([["xl/workbook.xml", '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><workbook><sheets/></workbook>']]);
	await assert.rejects(() => m.readXlsx(zip), /type definition/);
});

test("ods from odfpy: values, dates, formulas", async () => {
	const result = await m.importFile(fixture("sample.ods"), "sample.ods");
	assert.equal(result.kind, "ods");
	const data = dump(result.state, 0);
	assert.equal(data.A3, "héllo");
	assert.equal(data.C2, 6);
	assert.equal(data.C3, 7);
	assert.equal(data.D2, m.serialFromDate(2024, 3, 5));
});

test("numbers from numbers-parser: sheets, tables, numbers, text, dates, booleans", async () => {
	const result = await m.importFile(fixture("sample.numbers"), "sample.numbers");
	assert.equal(result.kind, "numbers");
	assert.deepEqual(result.state.doc.tabs.map((tab) => tab.name), ["Sales", "Second"]);
	const sales = dump(result.state, 0);
	assert.equal(sales.A1, "Item");
	assert.equal(sales.B2, 3);
	assert.equal(sales.C2, 1.5);
	assert.equal(sales.C3, 2.25);
	assert.equal(sales.A4, "Total");
	assert.equal(sales.A5, m.serialFromDate(2024, 3, 5));
	assert.equal(sales.B5, true);
	assert.equal(dump(result.state, 1).A1, "héllo");
	assert.equal(dump(result.state, 1).A2, 99);
});
