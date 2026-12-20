import { expect } from "@playwright/test";
import {
	canvasAlpha, canvasCellPoint, editCell, expectActiveCell, goToCell, pasteCells,
	prepareSheetsDatabase, readSheet, readyGrid, signInToSheets, test, writeSheet,
} from "./sheets-test-utils";

test.describe.configure({ timeout: 90_000 });
test.use({ serviceWorkers: "block" });

test.beforeAll(async ({ request }) => {
	test.setTimeout(90_000);
	await prepareSheetsDatabase(request);
});

test.beforeEach(async ({ page }) => {
	await signInToSheets(page);
});

test("create a sheet, edit and paste cells, undo and redo, then reopen", async ({ page, trackSheet }) => {
	const [created] = await Promise.all([
		page.waitForResponse((response) => new URL(response.url()).pathname === "/api/sheets" && response.request().method() === "POST"),
		page.getByRole("button", { name: "Blank sheet", exact: true }).click(),
	]);
	expect(created.status()).toBe(201);
	await page.waitForURL((url) => /^\/sheets\/[^/]+$/.test(url.pathname), { waitUntil: "commit" });
	const id = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1)!);
	trackSheet(id);

	const grid = await readyGrid(page);
	await goToCell(page, grid, "A1");
	await editCell(page, grid, "A1", "7");
	await expectActiveCell(grid, "A2:");
	await pasteCells(grid, "3\t5");
	await expectActiveCell(grid, "A2: 3");

	await goToCell(page, grid, "C1");
	await editCell(page, grid, "C1", "=SUM(A1,A2,B2)");
	await goToCell(page, grid, "C1");
	await expectActiveCell(grid, "C1: 15");
	await grid.press("Control+z");
	await expectActiveCell(grid, "C1:");
	await expect.poll(async () => {
		const { snapshot } = await readSheet(page, id);
		const tab = snapshot.doc.tabs[0].id;
		return snapshot.tabs[tab].some(([row, column, cell]) => row === 0 && column === 2 && cell.i !== undefined);
	}).toBe(false);
	await grid.press("Control+Shift+z");
	await expectActiveCell(grid, "C1: 15");

	await expect.poll(async () => {
		const { snapshot } = await readSheet(page, id);
		const tab = snapshot.doc.tabs[0].id;
		return snapshot.tabs[tab].map(([row, column, cell]) => [row, column, cell.i]);
	}).toEqual(expect.arrayContaining([[0, 0, "7"], [1, 0, "3"], [1, 1, "5"], [0, 2, "=SUM(A1,A2,B2)"]]));

	await page.reload();
	await goToCell(page, await readyGrid(page), "C1");
	await expectActiveCell(grid, "C1: 15");
	await expect(page.getByRole("textbox", { name: "Value or formula for C1" })).toHaveValue("=SUM(A1,A2,B2)");
});

test("zoomed canvas keeps frozen cells, drag selection, and merged editing aligned after scrolling", async ({ page, trackSheet }) => {
	const created = await writeSheet(page, "", "POST", { title: "Canvas interaction test" });
	const { id } = await created.json();
	trackSheet(id);
	const { snapshot, revision } = await readSheet(page, id);
	const tab = snapshot.doc.tabs[0].id;
	await writeSheet(page, `/${id}`, "PATCH", {
		id: "canvas-fixture", base: revision, label: "Prepare canvas cells",
		ops: [
			{ k: "tabMeta", id: tab, patch: { frozenR: 1, frozenC: 1, merges: [{ id: "wide-cell", rect: { r1: 47, c1: 7, r2: 47, c2: 8 } }] } },
			{ k: "set", tab, r: 0, c: 0, p: { i: "Needle frozen" } },
			{ k: "set", tab, r: 47, c: 4, p: { i: "7", s: { bg: "success" } } },
			{ k: "set", tab, r: 47, c: 7, p: { i: "Merged value" } },
			{ k: "set", tab, r: 123, c: 10, p: { i: "Needle far away" } },
		],
	});

	await page.goto(`/sheets/${id}`);
	const grid = await readyGrid(page);
	const zoom = page.getByRole("button", { name: "Zoom", exact: true });
	await zoom.click();
	await page.getByRole("menuitemcheckbox", { name: "125%", exact: true }).click();
	await expect(zoom).toHaveText("125%");
	await grid.evaluate((element) => element.scrollTo(300, 880));
	await expect(grid).toHaveAttribute("data-first-visible-row", "45");

	const viewport = { zoom: 1.25, frozenRows: 1, frozenColumns: 1 };
	const frozen = await canvasCellPoint(grid, 0, 0, viewport);
	const start = await canvasCellPoint(grid, 47, 4, viewport);
	const end = await canvasCellPoint(grid, 48, 5, viewport);
	const canvas = grid.locator("canvas");
	await expect.poll(() => canvasAlpha(canvas, start)).toBeGreaterThan(0);
	const blank = await canvasCellPoint(grid, 47, 5, viewport);
	await expect.poll(() => canvasAlpha(canvas, blank)).toBe(0);

	await page.mouse.click(frozen.x, frozen.y);
	await expectActiveCell(grid, "A1: Needle frozen");
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(end.x, end.y, { steps: 4 });
	await page.mouse.up();
	await expect(page.getByRole("textbox", { name: "Cell or range" })).toHaveValue("E48:F49");
	await expectActiveCell(grid, "E48: 7");

	const covered = await canvasCellPoint(grid, 47, 8, viewport);
	await page.mouse.dblclick(covered.x, covered.y);
	const editor = page.getByRole("textbox", { name: "Edit H48", exact: true });
	await expect(editor).toHaveValue("Merged value");
	await editor.fill("Edited merge");
	await editor.press("Tab");
	const anchor = await canvasCellPoint(grid, 47, 7, viewport);
	await page.mouse.click(anchor.x, anchor.y);
	const merged = await expectActiveCell(grid, "H48: Edited merge");
	await expect(merged).toHaveAttribute("aria-colspan", "2");

	await grid.press("Control+f");
	const search = page.getByRole("search", { name: "Find in sheet" });
	const query = search.getByRole("textbox", { name: "Find in sheet" });
	await expect(query).toBeFocused();
	await query.fill("needle");
	await expect(search.getByRole("status")).toHaveText("1 of 2");
	await expectActiveCell(grid, "A1: Needle frozen");
	await query.press("Enter");
	await expect(search.getByRole("status")).toHaveText("2 of 2");
	await expectActiveCell(grid, "K124: Needle far away");
	await expect.poll(async () => Number(await grid.getAttribute("data-first-visible-row"))).toBeGreaterThan(45);
	await query.press("Escape");
	await expect(search).toHaveCount(0);
	await expect(grid).toBeFocused();
	await expect.poll(async () => {
		const { snapshot: saved } = await readSheet(page, id);
		return saved.tabs[tab].find(([row, column]) => row === 47 && column === 7)?.[2].i;
	}).toBe("Edited merge");
});
