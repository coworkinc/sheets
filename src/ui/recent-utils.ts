import type { MouseEvent } from "react";
import type { WorkbookSummary } from "../server/types";
import type { WorkbookView } from "./recent-types";

export const WORKBOOK_VIEWS = [
	{ id: "recent", label: "Recent" },
	{ id: "starred", label: "Starred" },
	{ id: "trash", label: "Trash" },
] satisfies { id: WorkbookView; label: string }[];

export const OWNER_VIEWS = [
	{ id: "owned", label: "Own by me" },
	{ id: "shared", label: "Shared with me" },
] satisfies { id: WorkbookView; label: string }[];

export function workbookHref(id: string) {
	return "/sheets/" + encodeURIComponent(id);
}

export function openWorkbookRow(event: MouseEvent<HTMLTableRowElement>, id: string) {
	const target = event.target;
	if (event.defaultPrevented || !(target instanceof Element) || !event.currentTarget.contains(target)) return;
	if (target.closest("a, button, input")) return;
	window.location.href = workbookHref(id);
}

export function filterWorkbooks(books: WorkbookSummary[], view: WorkbookView, search: string) {
	const query = search.toLowerCase();
	return books.filter((book) => {
		if (book.trashed !== (view === "trash")) return false;
		if (view === "starred" && !book.starred) return false;
		if (view === "owned" && book.role !== "owner") return false;
		if (view === "shared" && book.role === "owner") return false;
		return !query || book.title.toLowerCase().includes(query);
	});
}

function workbookOpenKey(userId: string, workbookId: string) {
	return `mailflare:sheets:opened:${encodeURIComponent(userId)}:${encodeURIComponent(workbookId)}`;
}

export function rememberWorkbookOpen(userId: string, workbookId: string) {
	try {
		localStorage.setItem(workbookOpenKey(userId, workbookId), String(Math.floor(Date.now() / 1000)));
	} catch {
		// The workbook can still open when browser storage is unavailable.
	}
}

export function readWorkbookOpens(userId: string, books: WorkbookSummary[]) {
	const opened = new Map<string, number>();
	try {
		for (const book of books) {
			const at = Number(localStorage.getItem(workbookOpenKey(userId, book.id)));
			if (Number.isFinite(at) && at > 0) opened.set(book.id, at);
		}
	} catch {
		// Without browser storage, dates remain blank.
	}
	return opened;
}
