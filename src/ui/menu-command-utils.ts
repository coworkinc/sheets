import { apiFetch } from "@mailflare/plugin-sdk/ui";
import { cellId, type Rect } from "../engine/address";
import { isError } from "../engine/values";
import { cutContentOps } from "../model/menu-edits";
import { cellsInRect, SheetsProblem } from "../model/ops";
import { issueText, sheetsApi } from "./api";
import type { PasteMode, SheetMenuSelection } from "./menu-command-types";
import { workbookHref } from "./recent-utils";
import { captureSheetClipboard, fitsSheetClipboard, readSheetClipboard, rememberSheetClipboard, sheetPasteOps } from "./sheet-clipboard-utils";
import type { WorkbookApi } from "./use-workbook";

export const SHEET_SHORTCUTS = [
	["Alt + /", "Search the menus"],
	["Ctrl / ⌘ + /", "Keyboard shortcuts"],
	["Ctrl + Shift + F", "Hide or show menus"],
	["Ctrl + `", "Show or hide formulas"],
	["Ctrl / ⌘ + X / C / V", "Cut, copy, or paste"],
	["Shift + F10", "Open the selection menu"],
	["Ctrl / ⌘ + K", "Insert link"],
	["Ctrl / ⌘ + Alt + M", "Insert comment"],
	["Ctrl / ⌘ + B / I / U", "Bold, italic, or underline"],
	["Ctrl / ⌘ + F", "Find"],
	["Ctrl / ⌘ + D / R", "Fill down or right"],
	["Ctrl / ⌘ + Z", "Undo"],
	["Ctrl / ⌘ + Shift + Z", "Redo"],
	["Arrow keys", "Move the selection"],
	["Shift + arrow keys", "Extend the selection"],
	["F2", "Edit cell"],
	["Shift + F2", "Open or edit a cell note"],
	["Tab", "Move right"],
] as const;

export const SHEET_EMOJI = [
	["😀", "Smiling face"], ["👍", "Thumbs up"], ["👋", "Waving hand"], ["🎉", "Celebration"],
	["✅", "Check mark"], ["❌", "Cross mark"], ["⚠️", "Warning"], ["❓", "Question mark"],
	["⭐", "Star"], ["💡", "Light bulb"], ["📅", "Calendar"], ["📌", "Pushpin"],
	["📎", "Paperclip"], ["✉️", "Envelope"], ["📊", "Bar chart"], ["📈", "Rising chart"],
	["🔴", "Red circle"], ["🟡", "Yellow circle"], ["🟢", "Green circle"], ["🔵", "Blue circle"],
] as const;

export async function createMenuWorkbook(wb: WorkbookApi, action: "new" | "copy", title: string) {
	if (wb.saving !== "saved") throw new SheetsProblem("Wait for the current workbook to finish saving.");
	const path = action === "new" ? "" : "/" + encodeURIComponent(wb.id) + "/duplicate";
	const result = await sheetsApi<{ id: string }>(path, "POST", { title });
	window.location.assign(workbookHref(result.id));
}

export async function nameCurrentVersion(wb: WorkbookApi, revision: number, name: string) {
	if (wb.saving !== "saved" || revision !== wb.revision) throw new SheetsProblem("The workbook changed while this dialog was open. Reopen it to name the latest version.");
	await sheetsApi("/" + encodeURIComponent(wb.id) + "/history", "POST", { revision, name });
}

export function workbookLink(id: string) {
	return new URL(workbookHref(id), window.location.origin).href;
}

export async function createWorkbookLinkDraft(wb: WorkbookApi, mailbox: { id: string; localPart: string; hostname: string }) {
	const response = await apiFetch("/api/drafts", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ mailboxId: mailbox.id, from: `${mailbox.localPart}@${mailbox.hostname}`, subject: wb.meta.title, text: workbookLink(wb.id) }),
	});
	const result = await response.json().catch(() => null) as { draft?: { id: string }; error?: string } | null;
	if (!response.ok || !result?.draft?.id) throw new SheetsProblem(result?.error ?? "Mail could not create this draft.");
	return result.draft.id;
}

export async function copyFromMenu(selection: SheetMenuSelection, cut: boolean, current: () => boolean, notice: (message: string) => void) {
	if (!fitsSheetClipboard(selection.rect)) {
		notice("Select at most 2,001 rows and 101 columns to copy at once.");
		return;
	}
	const clipboard = captureSheetClipboard(selection);
	try {
		await navigator.clipboard.writeText(clipboard.text);
	} catch {
		notice("Clipboard access is unavailable. Use the keyboard shortcut with the grid focused.");
		return;
	}
	rememberSheetClipboard(clipboard, selection, false);
	if (!cut) return;
	if (!current()) {
		notice("The selection changed. Its contents were copied and the original cells were kept.");
		return;
	}
	const { wb, tab, rect } = selection;
	if (wb.commit(cutContentOps(tab.id, rect, wb.state!.data.get(tab.id)!), "Cut")) rememberSheetClipboard(clipboard, selection, true);
}

export async function pasteFromMenu(selection: SheetMenuSelection, mode: PasteMode, label: string, current: () => boolean, notice: (message: string) => void) {
	let clipboard: Awaited<ReturnType<typeof readSheetClipboard>>;
	try {
		clipboard = await readSheetClipboard(mode);
	} catch {
		notice("Clipboard access is unavailable. Allow clipboard access or use the paste keyboard shortcut.");
		return;
	}
	if (!current()) {
		notice("The selection changed. Choose where to paste and try again.");
		return;
	}
	try {
		const ops = sheetPasteOps(selection, clipboard.text, mode, clipboard.html);
		if (!ops.length && !clipboard.text) throw new SheetsProblem("The clipboard has no spreadsheet text to paste.");
		if (ops.some((op) => op.k === "set" && typeof op.p.i === "string" && op.p.i.length > 10000)) throw new SheetsProblem("A cell in the clipboard exceeds the 10,000-character limit.");
		selection.wb.commit(ops, label);
	} catch (failure) {
		notice(issueText(failure));
	}
}

export function columnStats(selection: SheetMenuSelection, area: Rect) {
	const { wb, tab } = selection;
	const cells = wb.state!.data.get(tab.id)!;
	const calc = wb.engine!.calc;
	const stats = new Map<number, { entries: number; errors: number; numbers: number; sum: number; min: number; max: number }>();
	for (const [r, c, cell] of cellsInRect(cells, area)) {
		if (cell.i === undefined) continue;
		const item = stats.get(c) ?? { entries: 0, errors: 0, numbers: 0, sum: 0, min: Infinity, max: -Infinity };
		const value = calc.get(tab.id, r, c);
		item.entries += 1;
		if (isError(value)) item.errors += 1;
		if (typeof value === "number" && Number.isFinite(value)) {
			item.numbers += 1;
			item.sum += value;
			item.min = Math.min(item.min, value);
			item.max = Math.max(item.max, value);
		}
		stats.set(c, item);
	}
	return [...stats].sort(([a], [b]) => a - b);
}

export function splitDestinationOccupied(selection: SheetMenuSelection, r: number, c: number) {
	const { wb, tab } = selection;
	const cell = wb.state!.data.get(tab.id)!.get(cellId(r, c));
	return cell?.i !== undefined || cell?.link !== undefined || cell?.src !== undefined || wb.engine!.calc.get(tab.id, r, c) !== null;
}
