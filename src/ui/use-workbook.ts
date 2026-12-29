"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cellId } from "../engine/address";
import { lockViolation } from "../model/locks";
import { applyOps, SheetsProblem } from "../model/ops";
import { createEngine, fromSnapshot, newId, type Snapshot } from "../model/state";
import type { Batch, Cell, Conflict, Op, RemoteBatch, State } from "../model/types";
import { issueText, sheetsApi, SheetsRequestError } from "./api";
import { takeImportNotice } from "./import-utils";
import { rememberWorkbookOpen } from "./recent-utils";
import { useWorkbookNotice } from "./use-workbook-notice";
import { startWorkbookSync } from "./workbook-sync";
import type { WorkbookSyncResponse } from "./workbook-sync-types";

export type Role = "owner" | "editor" | "commenter" | "viewer";
export type Person = { userId: string; name: string; tab: string; r: number; c: number };
export type Meta = { title: string; starred: boolean; trashed: boolean; role: Role };
export type Pending = Conflict & { mine: string | null };
type Loaded = { id: string; title: string; starred: boolean; trashed: boolean; revision: number; role: Role; viewerId?: string; snapshot: Snapshot };
type Step = { ops: Op[]; label: string };

export type WorkbookApi = ReturnType<typeof useWorkbook>;

/** A workbook open in the browser: edits apply at once, go to the server in order, and remote edits are fetched by revision. */
export function useWorkbook(id: string) {
	const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
	const [error, setError] = useState("");
	const [version, setVersion] = useState(0);
	const [meta, setMeta] = useState<Meta>({ title: "", starred: false, trashed: false, role: "viewer" });
	const [saving, setSaving] = useState<"saved" | "saving" | "error">("saved");
	const setNotice = useWorkbookNotice(id);
	const [people, setPeople] = useState<Person[]>([]);
	const [conflicts, setConflicts] = useState<Pending[]>([]);
	const [canUndo, setCanUndo] = useState(false);
	const [canRedo, setCanRedo] = useState(false);
	const [revision, setRevision] = useState(0);

	const state = useRef<State | null>(null);
	const engine = useRef<ReturnType<typeof createEngine> | null>(null);
	const known = useRef(0);
	const queue = useRef<Batch[]>([]);
	const sending = useRef(false);
	const resumeSync = useRef<(() => void) | null>(null);
	const own = useRef(new Set<string>());
	const undoStack = useRef<Step[]>([]);
	const redoStack = useRef<Step[]>([]);
	const cursor = useRef<{ tab: string; r: number; c: number } | null>(null);
	const role = useRef<Role>("viewer");
	const dead = useRef(false);

	const bump = useCallback(() => setVersion((value) => value + 1), []);
	const flags = () => {
		setCanUndo(undoStack.current.length > 0);
		setCanRedo(redoStack.current.length > 0);
	};

	const install = useCallback((loaded: Loaded) => {
		state.current = fromSnapshot(loaded.snapshot);
		engine.current = createEngine(state.current);
		known.current = loaded.revision;
		setRevision(loaded.revision);
		role.current = loaded.role;
		setMeta({ title: loaded.title, starred: loaded.starred, trashed: loaded.trashed, role: loaded.role });
		undoStack.current = [];
		redoStack.current = [];
		queue.current = [];
		flags();
		bump();
	}, [bump]);

	const load = useCallback(async (recordOpen = false, signal?: AbortSignal) => {
		try {
			const loaded = await sheetsApi<Loaded>("/" + encodeURIComponent(id) + (recordOpen ? "?open=1" : ""), "GET", undefined, signal);
			if (signal?.aborted || (signal && (sending.current || loaded.revision < known.current))) return false;
			install(loaded);
			if (recordOpen) {
				if (loaded.viewerId) rememberWorkbookOpen(loaded.viewerId, loaded.id);
				const importNotice = takeImportNotice(loaded.id);
				if (importNotice) setNotice(importNotice);
			}
			setStatus("ready");
		} catch (failure) {
			if (signal?.aborted) return false;
			setError(issueText(failure));
			setStatus("error");
		}
	}, [id, install, setNotice]);

	useEffect(() => {
		dead.current = false;
		void load(true);
		return () => {
			dead.current = true;
		};
	}, [load]);

	/** Applies operations to the local copy and tells the engine what to recalculate. Returns the undo steps. */
	const applyLocal = useCallback((ops: Op[], options?: { checkPrev?: boolean }) => {
		const current = state.current!;
		const result = applyOps(current, ops, options);
		const { calc, host } = engine.current!;
		if (result.reset) {
			host.refresh();
			calc.reset();
		} else {
			for (const [tab, row, col] of result.changed) host.grow(tab, row, col);
			calc.invalidate(result.changed);
		}
		bump();
		return result;
	}, [bump]);

	const reloadAfter = useCallback(async (message: string) => {
		await load();
		setNotice(message);
	}, [load, setNotice]);

	const pump = useCallback(async () => {
		if (sending.current) return;
		sending.current = true;
		setSaving("saving");
		try {
			while (queue.current.length && !dead.current) {
				const next = queue.current[0];
				let result: { revision: number; conflicts: Conflict[]; stale?: boolean };
				try {
					result = await sheetsApi("/" + encodeURIComponent(id), "PATCH", { ...next, base: known.current });
				} catch (failure) {
					if (failure instanceof SheetsRequestError && failure.status >= 400 && failure.status < 500 && failure.status !== 408 && failure.status !== 429) {
						queue.current = [];
						await reloadAfter(issueText(failure));
						setSaving("saved");
						return;
					}
					setSaving("error");
					await new Promise((resolve) => setTimeout(resolve, 3000));
					setSaving("saving");
					continue;
				}
				queue.current.shift();
				own.current.add(next.id);
				if (result.stale) {
					queue.current = [];
					await reloadAfter("Someone changed rows or columns at the same moment, so your last change was not applied.");
					break;
				}
				if (result.revision === known.current + 1) {
					known.current = result.revision;
					setRevision(result.revision);
				}
				if (result.conflicts.length) {
					const mine = new Map<string, string | null>();
					for (const op of next.ops) if (op.k === "set" && op.p.i !== undefined) mine.set(op.tab + "|" + cellId(op.r, op.c), op.p.i);
					const kept = result.conflicts.map((conflict) => ({ ...conflict, mine: mine.get(conflict.tab + "|" + cellId(conflict.r, conflict.c)) ?? null }));
					applyLocal(kept.map((conflict) => ({ k: "set", tab: conflict.tab, r: conflict.r, c: conflict.c, p: { i: conflict.theirs?.i ?? null, n: conflict.theirs?.n ?? null, s: conflict.theirs?.s ?? null } }) as Op));
					setConflicts((list) => [...list, ...kept]);
				}
			}
			setSaving("saved");
		} finally {
			sending.current = false;
			resumeSync.current?.();
		}
	}, [id, applyLocal, reloadAfter]);

	const commit = useCallback((ops: Op[], label: string, mode: "do" | "undo" | "redo" = "do", proposal?: string) => {
		if (!ops.length || !state.current) return false;
		if (role.current !== "owner" && role.current !== "editor") {
			setNotice("You have view-only access to this sheet.");
			return false;
		}
		if (role.current !== "owner") {
			const problem = lockViolation(state.current.doc, ops);
			if (problem) {
				setNotice(problem);
				return false;
			}
		}
		let result;
		try {
			result = applyLocal(ops);
		} catch (failure) {
			setNotice(failure instanceof SheetsProblem ? failure.message : "That change could not be made.");
			return false;
		}
		if (!result.applied.length) return false;
		const step = { ops: result.inverse, label };
		if (mode === "do") {
			undoStack.current.push(step);
			if (undoStack.current.length > 200) undoStack.current.shift();
			redoStack.current = [];
		} else if (mode === "undo") redoStack.current.push(step);
		else undoStack.current.push(step);
		flags();
		// The server accepts 5,000 operations at a time. A large format is split so the rest still save.
		for (let start = 0; start < result.applied.length; start += 4_000) {
			const part = result.applied.slice(start, start + 4_000);
			queue.current.push({ id: newId("o"), base: known.current, label, ops: part, ...(proposal && start === 0 ? { proposal } : {}) });
		}
		void pump();
		return true;
	}, [applyLocal, pump, setNotice]);

	const undo = useCallback(() => {
		const step = undoStack.current.pop();
		if (step) commit(step.ops, "Undo " + step.label.toLowerCase(), "undo");
		flags();
	}, [commit]);

	const redo = useCallback(() => {
		const step = redoStack.current.pop();
		if (step) commit(step.ops, step.label, "redo");
		flags();
	}, [commit]);

	const applyRemote = useCallback((batches: RemoteBatch[]) => {
		for (const batch of batches) {
			if (batch.revision <= known.current) continue;
			if (!own.current.has(batch.opId)) {
				try {
					const result = applyLocal(batch.ops);
					if (result.structural) {
						undoStack.current = [];
						redoStack.current = [];
						flags();
					}
				} catch {
					void load();
					return;
				}
			}
			known.current = batch.revision;
			setRevision(batch.revision);
		}
	}, [applyLocal, load]);

	useEffect(() => {
		if (status !== "ready") return;
		const connection = startWorkbookSync({
			workbookId: id,
			getRevision: () => known.current,
			isSaving: () => sending.current,
			async sync(signal) {
				try {
					const answer = await sheetsApi<WorkbookSyncResponse>("/" + encodeURIComponent(id) + "/sync", "POST", { after: known.current, at: cursor.current }, signal);
					if (signal.aborted) return;
					if (sending.current) return "defer";
					if (answer.reload) {
						if (await load(false, signal) === false) return "defer";
						if (!signal.aborted) setPeople(answer.presence);
					} else {
						applyRemote(answer.ops);
						role.current = answer.role;
						setMeta((value) => (value.title === answer.title && value.trashed === answer.trashed && value.role === answer.role && value.starred === answer.starred ? value : { title: answer.title, trashed: answer.trashed, role: answer.role, starred: answer.starred }));
						setPeople(answer.presence);
					}
				} catch (failure) {
					if (!signal.aborted && failure instanceof SheetsRequestError && failure.status === 404) {
						setError("This sheet is no longer available.");
						setStatus("error");
						return "stop";
					}
				}
			},
		});
		resumeSync.current = connection.resume;
		return () => {
			resumeSync.current = null;
			connection.stop();
		};
	}, [status, id, applyRemote, load]);

	useEffect(() => {
		const warn = (event: BeforeUnloadEvent) => {
			if (queue.current.length) event.preventDefault();
		};
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, []);

	const settings = useCallback(async (patch: { title?: string; starred?: boolean; trashed?: boolean }) => {
		setMeta((value) => ({ ...value, ...patch }));
		try {
			await sheetsApi("/" + encodeURIComponent(id) + "/settings", "PATCH", patch);
		} catch (failure) {
			setNotice(issueText(failure));
			void load();
		}
	}, [id, load, setNotice]);

	const resolveConflict = useCallback((conflict: Pending, keepMine: boolean) => {
		setConflicts((list) => list.filter((item) => item !== conflict));
		if (keepMine) commit([{ k: "set", tab: conflict.tab, r: conflict.r, c: conflict.c, p: { i: conflict.mine }, prev: conflict.theirs?.i ?? null }], "Keep my edit");
	}, [commit]);

	const cell = useCallback((tab: string, row: number, col: number): Cell | undefined => state.current?.data.get(tab)?.get(cellId(row, col)), []);
	const recalculate = useCallback(() => {
		engine.current?.host.refresh();
		engine.current?.calc.reset();
		bump();
	}, [bump]);
	const setCursor = useCallback((tab: string, r: number, c: number) => {
		cursor.current = { tab, r, c };
	}, []);

	return useMemo(() => ({
		id, status, error, version, meta, saving, setNotice, people, conflicts, resolveConflict, canUndo, canRedo, revision,
		state: state.current, engine: engine.current, commit, undo, redo, settings, reload: load, cell, setCursor, recalculate,
		editable: meta.role === "owner" || meta.role === "editor",
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}), [id, status, error, version, meta, saving, setNotice, people, conflicts, canUndo, canRedo, revision, commit, undo, redo, settings, load, cell, setCursor, recalculate, resolveConflict]);
}
