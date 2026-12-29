import { isUniqueConstraintError } from "@mailflare/plugin-sdk";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { users } from "@mailflare/plugin-sdk/host/db/schema";
import { recordActivity, recordEditSession } from "@mailflare/plugin-sdk/host/lib/activity/record";
import { and, eq } from "drizzle-orm";
import { blockOf, BLOCK_ROWS, cellCol, cellId, cellRow } from "../engine/address";
import { lockViolation } from "../model/locks";
import { applyOps, emptyState, isStructural, SheetsProblem } from "../model/ops";
import { newId } from "../model/state";
import type { ApplyResult, Batch, Cell, Doc, Op, RemoteBatch, State } from "../model/types";
import { notifyWorkbookRevision } from "./realtime";
import type { Database, Role, Scope, WorkbookRow, WorkbookSummary, WorkbookSummaryRow } from "./types";

const RANK: Record<Role, number> = { viewer: 0, commenter: 1, editor: 2, owner: 3 };
export const can = (role: Role, need: Role) => RANK[role] >= RANK[need];
export const nowSeconds = () => Math.floor(Date.now() / 1000);
const MAX_BLOCK_BYTES = 1_500_000;
const WORKBOOK_COLUMNS = "id, owner_id, title, starred, trashed, revision, doc, created_at, updated_at";

export async function readWorkbook(db: Database, id: string) {
	return db.prepare(`SELECT ${WORKBOOK_COLUMNS} FROM sheets_workbooks WHERE id = ?`).bind(id).first<WorkbookRow>();
}

export async function roleOf(db: Database, wb: WorkbookRow, userId: string): Promise<Role | null> {
	if (wb.owner_id === userId) return "owner";
	const row = await db.prepare("SELECT access_role FROM sheets_access WHERE workbook_id = ? AND user_id = ?").bind(wb.id, userId).first<{ access_role: string }>();
	return row && row.access_role in RANK ? (row.access_role as Role) : null;
}

/** The workbook if the person may use it at this level. A missing or hidden workbook is a 404, never a hint. */
export async function open(scope: Scope, id: string, need: Role = "viewer") {
	const wb = await readWorkbook(scope.db, id);
	const role = wb ? await roleOf(scope.db, wb, scope.user.id) : null;
	if (!wb || !role || (Number(wb.trashed) && role !== "owner")) throw new SheetsProblem("Sheet not found.", 404);
	if (!can(role, need)) throw new SheetsProblem("You do not have permission to do this.", 403);
	return { wb, role };
}

type BlockRow = { tab_id: string; block_no: number; cells: string };
type Load = { all: Set<string>; blocks: Map<string, Set<number>> };

function planLoad(doc: Doc, ops: Op[], everything: boolean): Load {
	const plan: Load = { all: new Set(), blocks: new Map() };
	// Moving rows or renaming a tab rewrites formulas in every tab, so those batches read and write them all.
	const rewrites = isStructural(ops) || ops.some((op) => op.k === "tabMeta" && op.patch.name !== undefined);
	if (everything || rewrites) doc.tabs.forEach((tab) => plan.all.add(tab.id));
	for (const op of ops) {
		if (op.k === "set") {
			const set = plan.blocks.get(op.tab) ?? new Set<number>();
			set.add(blockOf(op.r));
			plan.blocks.set(op.tab, set);
		} else if (op.k === "ins" || op.k === "del" || op.k === "tabDel") plan.all.add(op.k === "tabDel" ? op.id : op.tab);
	}
	return plan;
}

function parseBlock(text: string): [number, number, Cell][] {
	const parsed = JSON.parse(text);
	return Array.isArray(parsed) ? parsed : [];
}

async function loadState(db: Database, wb: WorkbookRow, plan: Load | "all"): Promise<{ state: State; loaded: Load }> {
	const doc = JSON.parse(wb.doc) as Doc;
	const state = emptyState();
	state.doc = doc;
	for (const tab of doc.tabs) state.data.set(tab.id, new Map());
	const rows: BlockRow[] = [];
	if (plan === "all") rows.push(...(await db.prepare("SELECT tab_id, block_no, cells FROM sheets_blocks WHERE workbook_id = ?").bind(wb.id).all<BlockRow>()).results);
	else {
		for (const tab of plan.all) rows.push(...(await db.prepare("SELECT tab_id, block_no, cells FROM sheets_blocks WHERE workbook_id = ? AND tab_id = ?").bind(wb.id, tab).all<BlockRow>()).results);
		for (const [tab, blocks] of plan.blocks) {
			if (plan.all.has(tab)) continue;
			const list = [...blocks];
			for (let start = 0; start < list.length; start += 40) {
				const chunk = list.slice(start, start + 40);
				rows.push(...(await db.prepare(`SELECT tab_id, block_no, cells FROM sheets_blocks WHERE workbook_id = ? AND tab_id = ? AND block_no IN (${chunk.map(() => "?").join(",")})`).bind(wb.id, tab, ...chunk).all<BlockRow>()).results);
			}
		}
	}
	for (const row of rows) {
		const cells = state.data.get(row.tab_id);
		if (!cells) continue;
		for (const [r, c, cell] of parseBlock(row.cells)) cells.set(cellId(r, c), cell);
	}
	return { state, loaded: plan === "all" ? { all: new Set(doc.tabs.map((tab) => tab.id)), blocks: new Map() } : plan };
}

/** The cells of some blocks of one tab, without reading the rest of the workbook. */
export async function readBlocks(db: Database, wb: WorkbookRow, tab: string, blocks: number[]) {
	const plan: Load = { all: new Set(), blocks: new Map([[tab, new Set(blocks)]]) };
	return (await loadState(db, wb, plan)).state;
}

export async function loadWholeState(db: Database, wb: WorkbookRow) {
	return (await loadState(db, wb, "all")).state;
}

function blockStatements(db: Database, wbId: string, state: State, writes: Map<string, Set<number> | "all">) {
	const statements: D1PreparedStatement[] = [];
	for (const [tab, which] of writes) {
		const cells = state.data.get(tab);
		if (!cells) continue;
		const groups = new Map<number, [number, number, Cell][]>();
		for (const [id, cell] of cells) {
			const block = blockOf(cellRow(id));
			if (which !== "all" && !which.has(block)) continue;
			const list = groups.get(block) ?? [];
			list.push([cellRow(id), cellCol(id), cell]);
			groups.set(block, list);
		}
		if (which === "all") statements.push(db.prepare("DELETE FROM sheets_blocks WHERE workbook_id = ? AND tab_id = ?").bind(wbId, tab));
		else for (const block of which) statements.push(db.prepare("DELETE FROM sheets_blocks WHERE workbook_id = ? AND tab_id = ? AND block_no = ?").bind(wbId, tab, block));
		for (const [block, list] of groups) {
			const text = JSON.stringify(list);
			if (text.length > MAX_BLOCK_BYTES) throw new SheetsProblem("These rows hold too much data for one block.", 413);
			statements.push(db.prepare("INSERT INTO sheets_blocks (workbook_id, tab_id, block_no, cells) VALUES (?, ?, ?, ?)").bind(wbId, tab, block, text));
		}
	}
	return statements;
}

/** A title no other sheet of this owner uses: "Name", then "Name 2", "Name 3". */
async function uniqueTitle(scope: Scope, title: string) {
	const rows = (await scope.db.prepare("SELECT title FROM sheets_workbooks WHERE owner_id = ?").bind(scope.user.id).all<{ title: string }>()).results;
	const taken = new Set(rows.map((row) => row.title.trim().toLowerCase()));
	if (!taken.has(title.trim().toLowerCase())) return title;
	let n = 2;
	while (taken.has(`${title} ${n}`.trim().toLowerCase())) n++;
	return `${title} ${n}`;
}

export async function createWorkbook(scope: Scope, input: { title: string; state: State }) {
	const id = newId("w");
	const title = await uniqueTitle(scope, input.title);
	const now = nowSeconds();
	const statements = [
		scope.db.prepare("INSERT INTO sheets_workbooks (id, owner_id, title, starred, trashed, revision, doc, created_at, updated_at) VALUES (?, ?, ?, 0, 0, 0, ?, ?, ?)").bind(id, scope.user.id, title, JSON.stringify(input.state.doc), now, now),
		...blockStatements(scope.db, id, input.state, new Map(input.state.doc.tabs.map((tab) => [tab.id, "all" as const]))),
	];
	await scope.db.batch(statements);
	await recordActivity(scope.env, { type: "sheets.created", actorUserId: scope.user.id, metadata: { documentId: id } });
	return id;
}

export async function listWorkbooks(scope: Scope): Promise<WorkbookSummary[]> {
	const rows = (await scope.db.prepare(
		`SELECT w.id, w.title, w.owner_id, w.starred, w.trashed, w.created_at, w.updated_at, w.revision, a.access_role,
			COALESCE(NULLIF(o.name, ''), o.email) AS owner_name,
			(SELECT COUNT(*) FROM sheets_access s WHERE s.workbook_id = w.id) AS shares
		FROM sheets_workbooks w
		LEFT JOIN users o ON o.id = w.owner_id
		LEFT JOIN sheets_access a ON a.workbook_id = w.id AND a.user_id = ?
		WHERE w.owner_id = ? OR a.user_id IS NOT NULL
		ORDER BY w.updated_at DESC LIMIT 300`,
	).bind(scope.user.id, scope.user.id).all<WorkbookSummaryRow>()).results;
	return rows.flatMap((row) => {
		const owned = row.owner_id === scope.user.id;
		if (Number(row.trashed) && !owned) return [];
		return [{
			id: row.id,
			title: row.title,
			role: owned ? "owner" : (row.access_role as Role),
			ownerName: row.owner_name,
			starred: !!Number(row.starred),
			trashed: !!Number(row.trashed),
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
			revision: Number(row.revision),
			shared: Number(row.shares) > 0 || !owned,
		}];
	});
}

export async function loadForClient(scope: Scope, id: string) {
	const { wb, role } = await open(scope, id);
	const state = await loadWholeState(scope.db, wb);
	return { wb, role, state };
}

export type BatchResult = { revision: number; conflicts: ApplyResult["conflicts"]; applied: number; duplicate?: boolean; stale?: boolean };

/**
 * Applies a person's batch against the stored workbook. Each cell edit merges by itself; an edit that expected
 * other text than what is stored is reported back as a conflict. Edits that move rows or columns must be made
 * against the latest revision, and any batch must have seen every such move since its base.
 */
export async function applyBatch(scope: Scope, id: string, batch: Batch, options: { restoring?: boolean; versionName?: string } = {}): Promise<BatchResult> {
	for (let attempt = 0; attempt < 4; attempt += 1) {
		const { wb, role } = await open(scope, id, "editor");
		if (Number(wb.trashed)) throw new SheetsProblem("This sheet is in the trash.", 409);
		if (role !== "owner") {
			const problem = lockViolation(JSON.parse(wb.doc) as Doc, batch.ops);
			if (problem) throw new SheetsProblem(problem, 403);
		}
		const duplicate = await scope.db.prepare("SELECT revision FROM sheets_ops WHERE workbook_id = ? AND actor_id = ? AND op_id = ?").bind(id, scope.user.id, batch.id).first<{ revision: number }>();
		if (duplicate) return { revision: Number(wb.revision), conflicts: [], applied: 0, duplicate: true };
		const revision = Number(wb.revision);
		if (batch.base > revision) throw new SheetsProblem("This edit was made on a newer version.", 409);
		if (isStructural(batch.ops) && batch.base !== revision) return { revision, conflicts: [], applied: 0, stale: true };
		if (batch.base < revision) {
			const moved = await scope.db.prepare("SELECT COUNT(*) AS n FROM sheets_ops WHERE workbook_id = ? AND revision > ? AND structural = 1").bind(id, batch.base).first<{ n: number }>();
			if (Number(moved?.n)) return { revision, conflicts: [], applied: 0, stale: true };
		}
		const { state, loaded } = await loadState(scope.db, wb, planLoad(JSON.parse(wb.doc) as Doc, batch.ops, !!options.restoring));
		const result = applyOps(state, batch.ops, { checkPrev: !options.restoring });
		if (!result.applied.length || (batch.proposal && result.conflicts.length)) return { revision, conflicts: result.conflicts, applied: 0 };
		const writes = new Map<string, Set<number> | "all">();
		for (const tab of loaded.all) writes.set(tab, "all");
		for (const [tab, blocks] of loaded.blocks) if (!writes.has(tab)) writes.set(tab, new Set(blocks));
		for (const op of result.applied) if (op.k === "tabAdd") writes.set(op.meta.id, "all");
		const dropped = result.applied.flatMap((op) => (op.k === "tabDel" ? [op.id] : []));
		const next = revision + 1;
		const now = nowSeconds();
		const statements = [
			scope.db.prepare("INSERT INTO sheets_ops (workbook_id, revision, op_id, actor_id, actor_name, label, structural, version_name, ops, inverse, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
				.bind(id, next, batch.id, scope.user.id, (scope.user.name || scope.user.email).slice(0, 160), batch.label.slice(0, 160), result.structural ? 1 : 0, options.versionName ?? null, JSON.stringify(result.applied), JSON.stringify(result.inverse), now),
			...dropped.map((tab) => scope.db.prepare("DELETE FROM sheets_blocks WHERE workbook_id = ? AND tab_id = ?").bind(id, tab)),
			...blockStatements(scope.db, id, state, writes),
			scope.db.prepare("UPDATE sheets_workbooks SET revision = ?, doc = ?, updated_at = ? WHERE id = ? AND revision = ?").bind(next, JSON.stringify(state.doc), now, id, revision),
		];
		if (batch.proposal) statements.push(scope.db.prepare("UPDATE sheets_proposals SET status = 'applied' WHERE id = ? AND actor_id = ? AND status = 'pending'").bind(batch.proposal, scope.user.id));
		try {
			await scope.db.batch(statements);
		} catch (error) {
			if (isUniqueConstraintError(error) && attempt < 3) continue;
			throw error;
		}
		await notifyWorkbookRevision(scope, id, next);
		await recordEditSession(scope.env, id, { type: "sheets.edited", actorUserId: scope.user.id, metadata: { documentId: id } });
		return { revision: next, conflicts: result.conflicts, applied: result.applied.length };
	}
	throw new SheetsProblem("The sheet is busy. Try again.", 409);
}

export async function history(scope: Scope, id: string) {
	await open(scope, id);
	const rows = (await scope.db.prepare("SELECT revision, actor_name, label, version_name, created_at FROM sheets_ops WHERE workbook_id = ? ORDER BY revision DESC LIMIT 200").bind(id).all<{ revision: number; actor_name: string; label: string; version_name: string | null; created_at: number }>()).results;
	return rows.map((row) => ({ revision: Number(row.revision), actor: row.actor_name, label: row.label, name: row.version_name, at: Number(row.created_at) }));
}

export async function nameVersion(scope: Scope, id: string, revision: number, name: string) {
	await open(scope, id, "editor");
	await scope.db.prepare("UPDATE sheets_ops SET version_name = ? WHERE workbook_id = ? AND revision = ?").bind(name, id, revision).run();
}

/** Returns the workbook to how it was after `revision`, as a new revision, by replaying the stored undo steps. */
export async function restore(scope: Scope, id: string, revision: number) {
	const { wb } = await open(scope, id, "editor");
	const head = Number(wb.revision);
	if (revision >= head) throw new SheetsProblem("This is already the latest version.");
	if (head - revision > 500) throw new SheetsProblem("This version is too old to restore.", 413);
	const rows = (await scope.db.prepare("SELECT revision, inverse FROM sheets_ops WHERE workbook_id = ? AND revision > ? ORDER BY revision DESC").bind(id, revision).all<{ revision: number; inverse: string }>()).results;
	const ops = rows.flatMap((row) => JSON.parse(row.inverse) as Op[]);
	if (!ops.length) throw new SheetsProblem("Nothing to restore.");
	return applyBatch(scope, id, { id: newId("r"), base: head, label: "Restored version " + revision, ops }, { restoring: true });
}

export async function sync(scope: Scope, id: string, after: number, at: { tab: string; r: number; c: number } | null | undefined) {
	const { wb, role } = await open(scope, id);
	const now = nowSeconds();
	if (at) {
		await scope.db.batch([
			scope.db.prepare("DELETE FROM sheets_presence WHERE workbook_id = ? AND user_id = ?").bind(id, scope.user.id),
			scope.db.prepare("INSERT INTO sheets_presence (workbook_id, user_id, user_name, tab_id, row_no, col_no, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, scope.user.id, (scope.user.name || scope.user.email).slice(0, 160), at.tab, at.r, at.c, now),
		]);
	}
	const revision = Number(wb.revision);
	let ops: RemoteBatch[] = [];
	let reload = false;
	if (revision - after > 100) reload = true;
	else if (revision > after) {
		const rows = (await scope.db.prepare("SELECT revision, op_id, actor_id, actor_name, label, ops, created_at FROM sheets_ops WHERE workbook_id = ? AND revision > ? ORDER BY revision LIMIT 100").bind(id, after).all<{ revision: number; op_id: string; actor_id: string; actor_name: string; label: string; ops: string; created_at: number }>()).results;
		ops = rows.map((row) => ({ revision: Number(row.revision), opId: row.op_id, actorId: row.actor_id, actorName: row.actor_name, label: row.label, ops: JSON.parse(row.ops) as Op[], at: Number(row.created_at) }));
	}
	const people = (await scope.db.prepare("SELECT user_id, user_name, tab_id, row_no, col_no FROM sheets_presence WHERE workbook_id = ? AND seen_at > ? AND user_id <> ?").bind(id, now - 20, scope.user.id).all<{ user_id: string; user_name: string; tab_id: string; row_no: number; col_no: number }>()).results;
	return { revision, title: wb.title, trashed: !!Number(wb.trashed), starred: !!Number(wb.starred), role, ops, reload, presence: people.map((p) => ({ userId: p.user_id, name: p.user_name, tab: p.tab_id, r: Number(p.row_no), c: Number(p.col_no) })) };
}

export async function updateSettings(scope: Scope, id: string, input: { title?: string; starred?: boolean; trashed?: boolean }) {
	const { wb, role } = await open(scope, id, "editor");
	if ((input.trashed !== undefined || input.starred !== undefined) && role !== "owner") throw new SheetsProblem("Only the owner can do this.", 403);
	await scope.db.prepare("UPDATE sheets_workbooks SET title = ?, starred = ?, trashed = ?, updated_at = ? WHERE id = ?").bind(input.title ?? wb.title, input.starred === undefined ? wb.starred : input.starred ? 1 : 0, input.trashed === undefined ? wb.trashed : input.trashed ? 1 : 0, nowSeconds(), id).run();
	if (input.trashed === true && !Number(wb.trashed)) await recordActivity(scope.env, { type: "sheets.deleted", actorUserId: scope.user.id, metadata: { documentId: id, kind: "trash" } });
	if (input.title !== undefined && input.title !== wb.title) await recordEditSession(scope.env, id, { type: "sheets.edited", actorUserId: scope.user.id, metadata: { documentId: id } });
}

export async function deleteForever(scope: Scope, id: string) {
	const { wb, role } = await open(scope, id, "owner");
	if (role !== "owner" || !Number(wb.trashed)) throw new SheetsProblem("Move the sheet to the trash first.", 409);
	await removeWorkbooks(scope.db, [id]);
	await recordActivity(scope.env, { type: "sheets.deleted", actorUserId: scope.user.id, metadata: { documentId: id, kind: "permanent" } });
}

async function removeWorkbooks(db: Database, ids: string[]) {
	const statements = ids.flatMap((id) => ["sheets_blocks", "sheets_ops", "sheets_access", "sheets_comments", "sheets_proposals", "sheets_presence"].map((table) => db.prepare(`DELETE FROM ${table} WHERE workbook_id = ?`).bind(id)).concat(db.prepare("DELETE FROM sheets_workbooks WHERE id = ?").bind(id)));
	for (let start = 0; start < statements.length; start += 40) await db.batch(statements.slice(start, start + 40));
}

/** Clean-up when an account is deleted: its workbooks go, and so do its shares and presence. */
export async function removeAccount(env: CloudflareEnv, userId: string) {
	const owned = (await env.DB.prepare("SELECT id FROM sheets_workbooks WHERE owner_id = ?").bind(userId).all<{ id: string }>()).results;
	await removeWorkbooks(env.DB, owned.map((row) => row.id));
	await env.DB.batch([
		env.DB.prepare("DELETE FROM sheets_access WHERE user_id = ?").bind(userId),
		env.DB.prepare("DELETE FROM sheets_presence WHERE user_id = ?").bind(userId),
		env.DB.prepare("DELETE FROM sheets_proposals WHERE actor_id = ?").bind(userId),
	]);
}

export async function accessList(scope: Scope, id: string) {
	const { wb, role } = await open(scope, id);
	const shares = (await scope.db.prepare("SELECT a.user_id, a.email, a.access_role, u.name FROM sheets_access a LEFT JOIN users u ON u.id = a.user_id WHERE a.workbook_id = ? ORDER BY a.created_at").bind(id).all<{ user_id: string; email: string; access_role: string; name: string | null }>()).results;
	const owner = await getDb(scope.env).select({ email: users.email, name: users.name }).from(users).where(eq(users.id, wb.owner_id)).limit(1);
	return { role, owner: owner[0] ?? { email: "", name: "" }, shares: role === "owner" ? shares.map((share) => ({ userId: share.user_id, email: share.email, name: share.name || share.email, role: share.access_role })) : [] };
}

export async function share(scope: Scope, id: string, email: string, role: "viewer" | "commenter" | "editor") {
	const { wb } = await open(scope, id, "owner");
	const [target] = await getDb(scope.env).select({ id: users.id, email: users.email }).from(users).where(and(eq(users.email, email), eq(users.disabled, false))).limit(1);
	if (!target) throw new SheetsProblem("No account on this server has that email.", 404);
	if (target.id === wb.owner_id) throw new SheetsProblem("This person owns the sheet.");
	await scope.db.batch([
		scope.db.prepare("DELETE FROM sheets_access WHERE workbook_id = ? AND user_id = ?").bind(id, target.id),
		scope.db.prepare("INSERT INTO sheets_access (workbook_id, user_id, email, access_role, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, target.id, target.email, role, nowSeconds()),
	]);
}

export async function unshare(scope: Scope, id: string, userId: string) {
	await open(scope, id, "owner");
	await scope.db.prepare("DELETE FROM sheets_access WHERE workbook_id = ? AND user_id = ?").bind(id, userId).run();
}

type CommentRow = { id: string; tab_id: string; row_no: number; col_no: number; parent_id: string | null; author_id: string; author_name: string; body: string; resolved: number; created_at: number };

export async function comments(scope: Scope, id: string) {
	await open(scope, id);
	const rows = (await scope.db.prepare("SELECT id, tab_id, row_no, col_no, parent_id, author_id, author_name, body, resolved, created_at FROM sheets_comments WHERE workbook_id = ? ORDER BY created_at LIMIT 1000").bind(id).all<CommentRow>()).results;
	return rows.map((row) => ({ id: row.id, tab: row.tab_id, r: Number(row.row_no), c: Number(row.col_no), parent: row.parent_id, authorId: row.author_id, author: row.author_name, body: row.body, resolved: !!Number(row.resolved), at: Number(row.created_at) }));
}

export async function addComment(scope: Scope, id: string, input: { tab: string; r: number; c: number; body: string; parent?: string }) {
	const { wb } = await open(scope, id, "commenter");
	if (!(JSON.parse(wb.doc) as Doc).tabs.some((tab) => tab.id === input.tab)) throw new SheetsProblem("This tab no longer exists.", 404);
	const commentId = newId("c");
	await scope.db.prepare("INSERT INTO sheets_comments (id, workbook_id, tab_id, row_no, col_no, parent_id, author_id, author_name, body, resolved, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)")
		.bind(commentId, id, input.tab, input.r, input.c, input.parent ?? null, scope.user.id, (scope.user.name || scope.user.email).slice(0, 160), input.body, nowSeconds()).run();
	return commentId;
}

export async function resolveComment(scope: Scope, id: string, commentId: string, resolved: boolean) {
	await open(scope, id, "commenter");
	await scope.db.prepare("UPDATE sheets_comments SET resolved = ? WHERE id = ? AND workbook_id = ?").bind(resolved ? 1 : 0, commentId, id).run();
}

export async function deleteComment(scope: Scope, id: string, commentId: string) {
	const { role } = await open(scope, id, "commenter");
	const row = await scope.db.prepare("SELECT author_id FROM sheets_comments WHERE id = ? AND workbook_id = ?").bind(commentId, id).first<{ author_id: string }>();
	if (!row) throw new SheetsProblem("Comment not found.", 404);
	if (row.author_id !== scope.user.id && role !== "owner") throw new SheetsProblem("You can only delete your own comments.", 403);
	await scope.db.batch([
		scope.db.prepare("DELETE FROM sheets_comments WHERE workbook_id = ? AND parent_id = ?").bind(id, commentId),
		scope.db.prepare("DELETE FROM sheets_comments WHERE id = ? AND workbook_id = ?").bind(commentId, id),
	]);
}

export { BLOCK_ROWS };
