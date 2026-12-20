import { expect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { CanvasViewport, SheetSnapshot } from "./sheets-test-types";

const EMAIL = "admin@example.com";
const PASSWORD = "demo-password-change-me";
const HEADER_HEIGHT = 24;
const ROW_HEADER_WIDTH = 44;
const ROW_HEIGHT = 20;
const COLUMN_WIDTH = 100;

export const test = base.extend<{ trackSheet: (id: string) => void }>({
	trackSheet: async ({ page }, use) => {
		const ids = new Set<string>();
		await use((id) => { ids.add(id); });
		for (const id of ids) {
			await writeSheet(page, `/${id}/settings`, "PATCH", { trashed: true });
			await writeSheet(page, `/${id}`, "DELETE");
		}
	},
});

export async function prepareSheetsDatabase(request: APIRequestContext) {
	const setup = await request.post("/api/setup/prepare");
	if (setup.status() !== 403 && setup.status() !== 503) await expect(setup).toBeOK();
	await expect(await request.post("/api/seed")).toBeOK();
}

export async function signInToSheets(page: Page) {
	const login = await page.request.post("/api/auth/login", { data: { email: EMAIL, password: PASSWORD } });
	await expect(login).toBeOK();
	await page.goto("/sheets", { waitUntil: "domcontentloaded" });
	await expect(page.getByRole("button", { name: "Blank sheet", exact: true }), "Wait for the Sheets home to load").toBeVisible({ timeout: 30_000 });
}

export async function readSheet(page: Page, id: string): Promise<SheetSnapshot> {
	const response = await page.request.get(`/api/sheets/${id}`);
	await expect(response).toBeOK();
	return response.json();
}

export async function writeSheet(page: Page, path: string, method: string, data?: object) {
	const response = await page.request.fetch(`/api/sheets${path}`, {
		method,
		data,
		headers: { Origin: new URL(page.url()).origin },
	});
	await expect(response).toBeOK();
	return response;
}

export async function readyGrid(page: Page) {
	const grid = page.getByRole("grid", { name: "Sheet1", exact: true });
	await expect(grid).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
	return grid;
}

export async function goToCell(page: Page, grid: Locator, address: string) {
	const nameBox = page.getByRole("textbox", { name: "Cell or range" });
	await nameBox.fill(address);
	await nameBox.press("Enter");
	await expect(grid).toBeFocused();
}

export async function expectActiveCell(grid: Locator, label: string) {
	const cell = grid.getByRole("gridcell", { name: label, exact: true });
	await expect(cell).toHaveAttribute("aria-selected", "true");
	const id = await cell.getAttribute("id");
	expect(id).toBeTruthy();
	await expect(grid).toHaveAttribute("aria-activedescendant", id!);
	return cell;
}

export async function editCell(page: Page, grid: Locator, address: string, value: string) {
	await grid.press("F2");
	const editor = page.getByRole("textbox", { name: `Edit ${address}`, exact: true });
	await editor.fill(value);
	await editor.press("Enter");
	await expect(grid).toBeFocused();
}

export async function pasteCells(grid: Locator, text: string) {
	await grid.evaluate((element, clipboardText) => {
		const clipboardData = new DataTransfer();
		clipboardData.setData("text/plain", clipboardText);
		element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
	}, text);
}

export async function canvasCellPoint(grid: Locator, row: number, column: number, viewport: CanvasViewport) {
	// The fixture uses default cell sizes. Coordinates are zero-based and only the scrollable panes move.
	const { zoom, frozenRows, frozenColumns } = viewport;
	return grid.evaluate((element, target) => {
		const bounds = element.getBoundingClientRect();
		return {
			x: bounds.left + (target.x - (target.frozenX ? 0 : element.scrollLeft)) * target.zoom,
			y: bounds.top + (target.y - (target.frozenY ? 0 : element.scrollTop)) * target.zoom,
		};
	}, {
		x: ROW_HEADER_WIDTH + (column + 0.5) * COLUMN_WIDTH,
		y: HEADER_HEIGHT + (row + 0.5) * ROW_HEIGHT,
		frozenX: column < frozenColumns,
		frozenY: row < frozenRows,
		zoom,
	});
}

export function canvasAlpha(canvas: Locator, point: { x: number; y: number }) {
	return canvas.evaluate((element, { x, y }) => {
		if (!(element instanceof HTMLCanvasElement)) throw new Error("Expected the grid canvas");
		const bounds = element.getBoundingClientRect();
		const pixelX = Math.floor((x - bounds.left) * element.width / bounds.width);
		const pixelY = Math.floor((y - bounds.top) * element.height / bounds.height);
		return element.getContext("2d")?.getImageData(pixelX, pixelY, 1, 1).data[3];
	}, point);
}
