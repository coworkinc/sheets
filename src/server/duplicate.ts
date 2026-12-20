import { SheetsProblem } from "../model/ops";
import { createWorkbook, loadWholeState, open } from "./store";
import type { Scope } from "./types";

export async function duplicateWorkbook(scope: Scope, id: string, requestedTitle?: string) {
	for (let attempt = 0; attempt < 3; attempt += 1) {
		const { wb } = await open(scope, id);
		if (Number(wb.trashed)) throw new SheetsProblem("This sheet is in the trash.", 409);

		const state = await loadWholeState(scope.db, wb);
		const { wb: latest } = await open(scope, id);
		if (Number(latest.trashed)) throw new SheetsProblem("This sheet is in the trash.", 409);
		if (Number(latest.revision) !== Number(wb.revision)) continue;

		const title = requestedTitle ?? `Copy of ${latest.title}`.slice(0, 150).trimEnd();
		return createWorkbook(scope, { title, state });
	}
	throw new SheetsProblem("This sheet is changing. Try duplicating it again.", 409);
}
