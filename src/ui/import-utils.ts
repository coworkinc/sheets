import { apiFetch } from "@mailflare/plugin-sdk/ui";
import type { WorkbookImport } from "./import-types";

export async function uploadWorkbook(file: File, errorMessage: string): Promise<WorkbookImport> {
	const response = await apiFetch("/api/sheets/import", {
		method: "POST",
		headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
		body: file,
	});
	const result = await response.json().catch(() => null) as (WorkbookImport & { error?: string }) | null;
	if (!response.ok || !result) throw new Error(result?.error ?? errorMessage);
	return result;
}

export function saveImportNotice(result: WorkbookImport) {
	if (!result.notes.length) return;
	try {
		sessionStorage.setItem(`mailflare:sheets:import:${result.id}`, result.notes.join(" "));
	} catch {
		// The workbook remains available when browser storage is disabled.
	}
}

export function takeImportNotice(id: string) {
	try {
		const key = `mailflare:sheets:import:${id}`;
		const notice = sessionStorage.getItem(key);
		sessionStorage.removeItem(key);
		return notice;
	} catch {
		return null;
	}
}
