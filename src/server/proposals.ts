import { blockOf, cellId, parseA1 } from "../engine/address";
import { SheetsProblem } from "../model/ops";
import { newId } from "../model/state";
import type { Batch, Doc } from "../model/types";
import { nowSeconds, open, readBlocks } from "./store";
import type { Scope } from "./types";

export type ProposalEdit = { r: number; c: number; before: string | null; value: string };
export type Proposal = { id: string; workbookId: string; tab: string; tabName: string; summary: string; edits: ProposalEdit[]; baseRevision: number; expiresAt: number };

const LIFETIME = 24 * 3600;

type Row = { id: string; workbook_id: string; base_revision: number; status: string; summary: string; payload: string; expires_at: number };

function fromRow(row: Row): Proposal {
	const payload = JSON.parse(row.payload) as { tab: string; tabName: string; edits: ProposalEdit[] };
	return { id: row.id, workbookId: row.workbook_id, tab: payload.tab, tabName: payload.tabName, summary: row.summary, edits: payload.edits, baseRevision: Number(row.base_revision), expiresAt: Number(row.expires_at) };
}

/** Records edits an assistant wants to make. Nothing is written to the workbook; a person applies them from the review screen. */
export async function createProposal(scope: Scope, workbookId: string, input: { tab: string; summary: string; edits: { ref: string; value: string }[] }) {
	const { wb } = await open(scope, workbookId, "editor");
	const doc = JSON.parse(wb.doc) as Doc;
	const tab = doc.tabs.find((candidate) => candidate.id === input.tab || candidate.name.toLowerCase() === input.tab.toLowerCase());
	if (!tab) throw new SheetsProblem("This tab does not exist.", 404);
	const targets = new Map<number, { r: number; c: number; value: string }>();
	for (const edit of input.edits) {
		const address = parseA1(edit.ref);
		if (!address) throw new SheetsProblem("Invalid cell " + edit.ref.slice(0, 16));
		targets.set(cellId(address.row, address.col), { r: address.row, c: address.col, value: edit.value });
	}
	const state = await readBlocks(scope.db, wb, tab.id, [...new Set([...targets.values()].map((edit) => blockOf(edit.r)))]);
	const cells = state.data.get(tab.id)!;
	const edits = [...targets.entries()].map(([id, edit]) => ({ r: edit.r, c: edit.c, before: cells.get(id)?.i ?? null, value: edit.value }));
	const id = newId("p");
	const now = nowSeconds();
	await scope.db.batch([
		scope.db.prepare("DELETE FROM sheets_proposals WHERE actor_id = ? AND expires_at < ?").bind(scope.user.id, now),
		scope.db.prepare("INSERT INTO sheets_proposals (id, workbook_id, actor_id, base_revision, status, summary, payload, created_at, expires_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)")
			.bind(id, workbookId, scope.user.id, Number(wb.revision), input.summary.slice(0, 2000), JSON.stringify({ tab: tab.id, tabName: tab.name, edits }), now, now + LIFETIME),
	]);
	return { id, url: "/sheets/" + workbookId + "?review=" + id, edits: edits.length };
}

export async function listProposals(scope: Scope, workbookId: string) {
	await open(scope, workbookId, "editor");
	const rows = (await scope.db.prepare("SELECT id, workbook_id, base_revision, status, summary, payload, expires_at FROM sheets_proposals WHERE workbook_id = ? AND actor_id = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at DESC LIMIT 20").bind(workbookId, scope.user.id, nowSeconds()).all<Row>()).results;
	return rows.map(fromRow);
}

export async function readProposal(scope: Scope, workbookId: string, proposalId: string) {
	await open(scope, workbookId, "editor");
	const row = await scope.db.prepare("SELECT id, workbook_id, base_revision, status, summary, payload, expires_at FROM sheets_proposals WHERE id = ? AND workbook_id = ? AND actor_id = ?").bind(proposalId, workbookId, scope.user.id).first<Row>();
	if (!row || row.status !== "pending" || Number(row.expires_at) < nowSeconds()) throw new SheetsProblem("This suggestion has expired or was already applied.", 404);
	return fromRow(row);
}

export async function dismissProposal(scope: Scope, workbookId: string, proposalId: string) {
	await open(scope, workbookId, "editor");
	await scope.db.prepare("UPDATE sheets_proposals SET status = 'dismissed' WHERE id = ? AND workbook_id = ? AND actor_id = ?").bind(proposalId, workbookId, scope.user.id).run();
}

/** A batch tied to a suggestion may only write what the suggestion proposed, and only where the cell is as it was. */
export async function checkProposalBatch(scope: Scope, workbookId: string, batch: Batch) {
	if (!batch.proposal) return;
	const proposal = await readProposal(scope, workbookId, batch.proposal);
	const allowed = new Map(proposal.edits.map((edit) => [cellId(edit.r, edit.c), edit]));
	for (const op of batch.ops) {
		const edit = op.k === "set" && op.tab === proposal.tab ? allowed.get(cellId(op.r, op.c)) : undefined;
		if (!edit || op.k !== "set" || op.p.i !== edit.value || (op.prev ?? null) !== edit.before || Object.keys(op.p).some((key) => key !== "i" && key !== "n")) {
			throw new SheetsProblem("A change falls outside the suggestion.", 409);
		}
	}
}
