import assert from "node:assert/strict";
import test from "node:test";
import { cellInput, createSheet, grantSheetRole, setCell, sheetsApiFixture } from "./api-fixture.mjs";

test("Sheets persists edits across blocks, deduplicates retries and restores a version as a new revision", async (t) => {
	const call = await sheetsApiFixture(t);
	const { params, tab } = await createSheet(call);
	const initial = { id: "initial", base: 0, label: "Initial values", ops: [setCell(tab, 0, 0, "12"), setCell(tab, 128, 0, "=A1*2")] };
	assert.deepEqual(await call("owner", "PATCH", "sheets/[id]", { params, data: initial }), { revision: 1, applied: 2, conflicts: [] });
	await call("owner", "POST", "sheets/[id]/history", { params, data: { revision: 1, name: "Original" } });

	const update = { id: "update", base: 1, label: "Change input", ops: [setCell(tab, 0, 0, "25", "12")] };
	assert.deepEqual(await call("owner", "PATCH", "sheets/[id]", { params, data: update }), { revision: 2, applied: 1, conflicts: [] });
	assert.deepEqual(await call("owner", "PATCH", "sheets/[id]", { params, data: initial }), { revision: 2, applied: 0, conflicts: [], duplicate: true });
	const saved = await call("owner", "GET", "sheets/[id]", { params });
	assert.equal(cellInput(saved.snapshot, tab, 0, 0), "25");
	assert.equal(cellInput(saved.snapshot, tab, 128, 0), "=A1*2");

	const restored = await call("owner", "POST", "sheets/[id]/restore", { params, data: { revision: 1 } });
	assert.equal(restored.revision, 3);
	const reopened = await call("owner", "GET", "sheets/[id]", { params });
	assert.equal(reopened.revision, 3);
	assert.equal(cellInput(reopened.snapshot, tab, 0, 0), "12");
	assert.equal(cellInput(reopened.snapshot, tab, 128, 0), "=A1*2");
	const history = await call("owner", "GET", "sheets/[id]/history", { params });
	assert.deepEqual(history.map(({ revision, name }) => [revision, name]), [[3, null], [2, null], [1, "Original"]]);
});

test("Sheets sync returns independent edits from the same base and a competing write cannot overwrite the cell", async (t) => {
	const call = await sheetsApiFixture(t);
	const { params, tab } = await createSheet(call);
	await grantSheetRole(call, params, "editor");

	const first = { id: "owner-first", base: 0, ops: [setCell(tab, 0, 0, "owner value")] };
	const independent = { id: "editor-first", base: 0, ops: [setCell(tab, 0, 1, "editor value")] };
	assert.equal((await call("owner", "PATCH", "sheets/[id]", { params, data: first })).revision, 1);
	assert.equal((await call("editor", "PATCH", "sheets/[id]", { params, data: independent })).revision, 2);

	const competing = { id: "editor-conflict", base: 0, ops: [setCell(tab, 0, 0, "different value")] };
	const conflict = await call("editor", "PATCH", "sheets/[id]", { params, data: competing });
	assert.equal(conflict.revision, 2);
	assert.equal(conflict.applied, 0);
	assert.deepEqual(conflict.conflicts, [{ tab, r: 0, c: 0, theirs: { i: "owner value" } }]);

	const synced = await call("editor", "POST", "sheets/[id]/sync", { params, data: { after: 0 } });
	assert.equal(synced.reload, false);
	assert.deepEqual(synced.ops.map(({ revision, opId, actorId }) => [revision, opId, actorId]), [
		[1, "owner-first", "owner"],
		[2, "editor-first", "editor"],
	]);

	await call("owner", "PATCH", "sheets/[id]", {
		params, data: { id: "insert", base: 2, ops: [{ k: "ins", tab, axis: "r", at: 0, n: 1 }] },
	});
	const stale = await call("editor", "PATCH", "sheets/[id]", {
		params, data: { id: "stale-address", base: 2, ops: [setCell(tab, 0, 1, "stale edit", "editor value")] },
	});
	assert.deepEqual(stale, { revision: 3, applied: 0, conflicts: [], stale: true });

	const { snapshot } = await call("owner", "GET", "sheets/[id]", { params });
	assert.equal(cellInput(snapshot, tab, 0, 1), undefined);
	assert.equal(cellInput(snapshot, tab, 1, 0), "owner value");
	assert.equal(cellInput(snapshot, tab, 1, 1), "editor value");
});

test("Sheets enforces sharing roles, protects locked cells and revokes access", async (t) => {
	const call = await sheetsApiFixture(t);
	const { params, tab } = await createSheet(call);
	for (const role of ["viewer", "commenter", "editor"]) await grantSheetRole(call, params, role);
	await call("outsider", "GET", "sheets/[id]", { params, status: 404 });
	const viewer = await call("viewer", "GET", "sheets/[id]", { params });
	assert.equal(viewer.role, "viewer");

	const comment = { tab, r: 0, c: 0, body: "Please check this total." };
	await call("viewer", "POST", "sheets/[id]/comments", { params, data: comment, status: 403 });
	const { id: commentId } = await call("commenter", "POST", "sheets/[id]/comments", { params, data: comment, status: 201 });
	const comments = await call("viewer", "GET", "sheets/[id]/comments", { params });
	assert.deepEqual(comments.map(({ id, authorId, body }) => [id, authorId, body]), [[commentId, "commenter", comment.body]]);

	const editableCell = { id: "edit-unlocked", base: 0, ops: [setCell(tab, 0, 1, "permitted")] };
	for (const actor of ["viewer", "commenter"]) {
		await call(actor, "PATCH", "sheets/[id]", { params, data: editableCell, status: 403 });
	}
	assert.equal((await call("editor", "PATCH", "sheets/[id]", { params, data: editableCell })).revision, 1);
	await call("editor", "PUT", "sheets/[id]/access", { params, data: { email: "outsider@example.test", role: "viewer" }, status: 403 });
	await call("outsider", "GET", "sheets/[id]", { params, status: 404 });

	await call("owner", "PATCH", "sheets/[id]", {
		params,
		data: { id: "protect", base: 1, ops: [{ k: "tabMeta", id: tab, patch: { locks: [{ id: "lock-a1", rect: { r1: 0, c1: 0, r2: 0, c2: 0 } }] } }] },
	});
	const lockedEdit = { id: "edit-locked", base: 2, ops: [setCell(tab, 0, 0, "owner only")] };
	const denied = await call("editor", "PATCH", "sheets/[id]", { params, data: lockedEdit, status: 403 });
	assert.match(denied.error, /protected range/i);
	const locked = await call("owner", "GET", "sheets/[id]", { params });
	assert.equal(locked.revision, 2);
	assert.equal(cellInput(locked.snapshot, tab, 0, 0), undefined);
	await call("owner", "PATCH", "sheets/[id]", { params, data: lockedEdit });
	const saved = await call("viewer", "GET", "sheets/[id]", { params });
	assert.equal(cellInput(saved.snapshot, tab, 0, 0), "owner only");
	assert.equal(cellInput(saved.snapshot, tab, 0, 1), "permitted");

	await call("owner", "DELETE", "sheets/[id]/access", { params, data: { userId: "viewer" } });
	await call("viewer", "GET", "sheets/[id]", { params, status: 404 });
	await call("viewer", "POST", "sheets/[id]/sync", { params, data: { after: 0 }, status: 404 });
});

test("Sheets rejects invalid mutations before changing the saved revision", async (t) => {
	const call = await sheetsApiFixture(t);
	const { params, tab } = await createSheet(call);
	const batch = { id: "edit", base: 0, ops: [setCell(tab, 0, 0, "should not save")] };
	await call(null, "GET", "sheets/[id]", { params, status: 401 });
	await call("owner", "PATCH", "sheets/[id]", { params, data: batch, origin: "https://elsewhere.example.test", status: 403 });
	await call("owner", "PATCH", "sheets/[id]", {
		params, data: { ...batch, ops: [setCell(tab, -1, 0, "invalid row")] }, status: 400,
	});
	const sheet = await call("owner", "GET", "sheets/[id]", { params });
	assert.equal(sheet.revision, 0);
	assert.deepEqual(sheet.snapshot.tabs[tab], []);
});
