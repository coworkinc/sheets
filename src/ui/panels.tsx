"use client";

import { useCallback, useEffect, useMemo, useState, type Ref } from "react";
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogHeader, DialogTitle, Input, Select, Skeleton, Textarea, ToolbarButton } from "@mailflare/plugin-sdk/ui";
import { Copy, Link2, X } from "@mailflare/plugin-sdk/host/components/icons";
import { a1, cellId } from "../engine/address";
import { createEngine } from "../model/state";
import { applyOps } from "../model/ops";
import type { Op, State, TabMeta } from "../model/types";
import { formatValue } from "../engine/format";
import { issueText, sheetsApi, useT } from "./api";
import type { Sel } from "./grid-utils";
import type { WorkbookApi } from "./use-workbook";

type Shares = { role: string; owner: { email: string; name: string }; shares: { userId: string; email: string; name: string; role: string }[] };

const roleLabel = (role: string, t: (text: string) => string) => t(role === "viewer" ? "Can view" : role === "commenter" ? "Can comment" : role === "editor" ? "Can edit" : role);

export function ShareDialog({ wb, id, onClose }: { wb: WorkbookApi; id: string; onClose: () => void }) {
	const t = useT();
	const [data, setData] = useState<Shares | null>(null);
	const [email, setEmail] = useState("");
	const [role, setRole] = useState<"viewer" | "commenter" | "editor">("editor");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [copied, setCopied] = useState(false);
	const base = "/" + encodeURIComponent(id) + "/access";
	const refresh = useCallback(() => sheetsApi<Shares>(base).then(setData).catch((failure) => setError(issueText(failure))), [base]);
	useEffect(() => void refresh(), [refresh]);
	const owner = wb.meta.role === "owner";
	const copyLink = async () => {
		try {
			await navigator.clipboard.writeText(window.location.href);
			setCopied(true);
		} catch {
			setError(t("Could not copy the link. You can copy it from the address bar."));
		}
	};
	return (
		<Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
			<DialogContent>
				<DialogHeader><DialogTitle className="pr-6 truncate">{t("Share \"{name}\"", { name: wb.meta.title })}</DialogTitle></DialogHeader>
				{error && <Alert tone="danger" role="alert" className="mb-4">{error}</Alert>}
				{owner && (
					<form className="flex gap-2" onSubmit={async (event) => {
						event.preventDefault();
						if (!email.trim()) return;
						setBusy(true);
						setError("");
						try {
							await sheetsApi(base, "PUT", { email, role });
							setEmail("");
							await refresh();
						} catch (failure) { setError(issueText(failure)); }
						finally { setBusy(false); }
					}}>
						<Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={t("Add people by email")} aria-label={t("Add people by email")} />
						<Select value={role} onChange={(event) => setRole(event.target.value as typeof role)} className="h-10 text-sm" aria-label={t("Access")}>
							<option value="viewer">{t("Can view")}</option>
							<option value="commenter">{t("Can comment")}</option>
							<option value="editor">{t("Can edit")}</option>
						</Select>
						<Button type="submit" disabled={busy || !email.trim()}>{t("Share")}</Button>
					</form>
				)}
				<h3 className="mb-2 mt-6 text-sm font-medium text-fg">{t("People with access")}</h3>
				{!data ? <Skeleton className="h-16" /> : data.shares.length === 0 ? (
					<p className="text-sm text-fg-muted">{owner ? t("Only you have access") : t("Shared by {name}", { name: data.owner.name || data.owner.email })}</p>
				) : (
					<ul className="space-y-1">
						{data.shares.map((share) => (
							<li key={share.userId} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-muted">
								<span className="min-w-0 flex-1"><span className="block truncate text-fg">{share.name}</span><span className="block truncate text-xs text-fg-muted">{share.email}</span></span>
								<span className="shrink-0 text-xs text-fg-muted">{roleLabel(share.role, t)}</span>
								{owner && <ToolbarButton label={t("Remove")} disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await sheetsApi(base, "DELETE", { userId: share.userId }); await refresh(); } catch (failure) { setError(issueText(failure)); } finally { setBusy(false); } }} icon={<X className="size-3.5" />} />}
							</li>
						))}
					</ul>
				)}
				<h3 className="mb-2 mt-6 text-sm font-medium text-fg">{t("General access")}</h3>
				<div className="flex items-center gap-3 rounded-lg border border-line p-3 text-sm">
					<Link2 className="size-4.5 shrink-0 text-fg-muted" />
					<span className="min-w-0 flex-1 text-fg-body">{t("Restricted — only people added above")}</span>
					<Button type="button" variant="outline" size="sm" onClick={() => void copyLink()}><Copy className="size-4" />{copied ? t("Link copied") : t("Copy link")}</Button>
				</div>
				<p className="mt-3 text-xs text-fg-muted">{t("People you share with can see all the data in this sheet. Mail sources stay behind each person's own mailbox access.")}</p>
			</DialogContent>
		</Dialog>
	);
}

type Revision = { revision: number; actor: string; label: string; name: string | null; at: number };

export function HistoryPanel({ wb, id }: { wb: WorkbookApi; id: string }) {
	const t = useT();
	const [items, setItems] = useState<Revision[] | null>(null);
	const [error, setError] = useState("");
	const base = "/" + encodeURIComponent(id);
	const refresh = useCallback(() => sheetsApi<Revision[]>(base + "/history").then(setItems).catch((failure) => setError(issueText(failure))), [base]);
	useEffect(() => void refresh(), [refresh, wb.revision]);
	return (
		<div className="space-y-3 px-4 pb-4 pt-3">
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{!items ? <Skeleton className="h-16" /> : (
				<ul className="divide-y divide-line text-sm">
					{items.map((item) => (
						<li key={item.revision} className="space-y-1 py-2">
							<div className="flex items-center justify-between gap-2"><span className="font-medium">{item.name ?? item.label}</span><span className="text-xs text-fg-muted">#{item.revision}</span></div>
							<div className="text-xs text-fg-muted">{item.actor} · {new Date(item.at * 1000).toLocaleString()}</div>
							{wb.editable && item.revision < wb.revision && (
								<div className="flex gap-2">
									<Button size="sm" variant="outline" onClick={async () => {
										const name = window.prompt(t("Name this version"), item.name ?? "");
										if (name?.trim()) { await sheetsApi(base + "/history", "POST", { revision: item.revision, name: name.trim() }); await refresh(); }
									}}>{t("Name")}</Button>
									<Button size="sm" variant="outline" onClick={async () => {
										try {
											await sheetsApi(base + "/restore", "POST", { revision: item.revision });
											await wb.reload();
											wb.setNotice(t("Restored version {n}. Undo it from the history if needed.", { n: item.revision }));
										} catch (failure) { setError(issueText(failure)); }
									}}>{t("Restore")}</Button>
								</div>
							)}
						</li>
					))}
					{items.length === 0 && <li className="py-2 text-fg-muted">{t("No changes yet.")}</li>}
				</ul>
			)}
			<p className="text-xs text-fg-muted">{t("Restoring adds a new version on top; nothing is lost.")}</p>
		</div>
	);
}

type Comment = { id: string; tab: string; r: number; c: number; parent: string | null; authorId: string; author: string; body: string; resolved: boolean; at: number };

export function CommentsPanel({ wb, id, tab, sel, comments, refresh, inputRef, compose, onComposeDone }: { wb: WorkbookApi; id: string; tab: TabMeta; sel: Sel; comments: Comment[]; refresh: () => void; inputRef?: Ref<HTMLTextAreaElement>; compose?: boolean; onComposeDone?: () => void }) {
	const t = useT();
	const [text, setText] = useState("");
	const [error, setError] = useState("");
	const at = sel.a;
	const base = "/" + encodeURIComponent(id) + "/comments";
	const here = comments.filter((comment) => comment.tab === tab.id && comment.r === at.r && comment.c === at.c);
	const roots = here.filter((comment) => !comment.parent);
	const parent = compose ? undefined : roots[0];
	const canComment = wb.meta.role !== "viewer";
	return (
		<div className="space-y-3 px-4 pb-4 pt-3">
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{roots.length === 0 && <p className="text-sm text-fg-muted">{t("No comments on this cell.")}</p>}
			{roots.map((root) => (
				<div key={root.id} className="space-y-1 rounded-lg border border-line p-2 text-sm">
					{[root, ...here.filter((reply) => reply.parent === root.id)].map((comment) => (
						<div key={comment.id}><span className="font-medium">{comment.author}</span> <span className="text-xs text-fg-muted">{new Date(comment.at * 1000).toLocaleString()}</span><p className="whitespace-pre-wrap text-fg-body">{comment.body}</p></div>
					))}
					<div className="flex gap-2">
						<Button size="sm" variant="ghost" disabled={!canComment} onClick={async () => { await sheetsApi(base + "/" + root.id, "PATCH", { resolved: !root.resolved }); refresh(); }}>{root.resolved ? t("Reopen") : t("Resolve")}</Button>
						<Button size="sm" variant="ghost" onClick={async () => { try { await sheetsApi(base + "/" + root.id, "DELETE"); refresh(); } catch (failure) { setError(issueText(failure)); } }}>{t("Delete")}</Button>
					</div>
				</div>
			))}
			{canComment ? (
				<form className="space-y-2" onSubmit={async (event) => {
					event.preventDefault();
					setError("");
					try {
						await sheetsApi(base, "POST", { tab: tab.id, r: at.r, c: at.c, body: text, ...(parent ? { parent: parent.id } : {}) });
						setText("");
						onComposeDone?.();
						refresh();
					} catch (failure) { setError(issueText(failure)); }
				}}>
					<Textarea ref={inputRef} value={text} onChange={(event) => setText(event.target.value)} placeholder={parent ? t("Reply") : t("Add a comment")} rows={3} aria-label={t("Comment")} />
					<Button size="sm" type="submit" disabled={!text.trim()}>{parent ? t("Reply") : t("Comment")}</Button>
				</form>
			) : <p className="text-sm text-fg-muted">{t("You have view-only access.")}</p>}
		</div>
	);
}

type ProposalEdit = { r: number; c: number; before: string | null; value: string };
type Proposal = { id: string; tab: string; tabName: string; summary: string; edits: ProposalEdit[]; expiresAt: number };

/** Runs the edits on a copy of the tab and compares results, so the person sees numbers before anything is written. */
export function previewProposal(state: State, proposal: Proposal, skip: Set<number>) {
	const current = createEngine(state);
	const tabData = state.data.get(proposal.tab) ?? new Map();
	const copy: State = { doc: state.doc, data: new Map(state.data) };
	copy.data.set(proposal.tab, new Map([...tabData].map(([key, cell]) => [key, { ...cell }])));
	const ops: Op[] = proposal.edits.flatMap((edit, index) => (skip.has(index) ? [] : [{ k: "set", tab: proposal.tab, r: edit.r, c: edit.c, p: { i: edit.value } } as Op]));
	applyOps(copy, ops);
	const next = createEngine(copy);
	const show = (engine: ReturnType<typeof createEngine>, r: number, c: number) => formatValue(engine.calc.get(proposal.tab, r, c), { currency: state.doc.currency }).text;
	const rows = proposal.edits.map((edit) => ({ ref: a1(edit.r, edit.c), before: tabData.get(cellId(edit.r, edit.c))?.i ?? "", beforeValue: show(current, edit.r, edit.c), after: edit.value, afterValue: skip.has(proposal.edits.indexOf(edit)) ? "" : show(next, edit.r, edit.c) }));
	const edited = new Set(proposal.edits.map((edit) => cellId(edit.r, edit.c)));
	const downstream: { ref: string; before: string; after: string }[] = [];
	for (const [key, cell] of tabData) {
		if (edited.has(key) || !cell.i?.startsWith("=") || downstream.length >= 20) continue;
		const r = Math.floor(key / 200);
		const c = key % 200;
		const before = show(current, r, c);
		const after = show(next, r, c);
		if (before !== after) downstream.push({ ref: a1(r, c), before, after });
	}
	return { rows, downstream };
}

export function ReviewPanel({ wb, id, focus }: { wb: WorkbookApi; id: string; focus: string | null }) {
	const t = useT();
	const [items, setItems] = useState<Proposal[] | null>(null);
	const [chosen, setChosen] = useState<string | null>(focus);
	const [skip, setSkip] = useState<Set<number>>(new Set());
	const [error, setError] = useState("");
	const [applying, setApplying] = useState(false);
	const base = "/" + encodeURIComponent(id) + "/proposals";
	const refresh = useCallback(() => sheetsApi<Proposal[]>(base).then((list) => {
		setItems(list);
		setChosen((value) => value && list.some((item) => item.id === value) ? value : focus ? null : list[0]?.id ?? null);
	}).catch((failure) => setError(issueText(failure))), [base, focus]);
	useEffect(() => {
		if (wb.saving === "saved") void refresh().finally(() => setApplying(false));
	}, [refresh, wb.saving]);
	const proposal = items?.find((item) => item.id === chosen) ?? null;
	const preview = useMemo(() => (proposal && wb.state ? previewProposal(wb.state, proposal, skip) : null),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[proposal, skip, wb.version]);
	const apply = () => {
		if (!proposal || applying) return;
		const ops: Op[] = proposal.edits.flatMap((edit, index) => (skip.has(index) ? [] : [{ k: "set", tab: proposal.tab, r: edit.r, c: edit.c, p: { i: edit.value }, prev: edit.before } as Op]));
		const stale = ops.some((op) => op.k === "set" && (wb.cell(op.tab, op.r, op.c)?.i ?? null) !== (op.prev ?? null));
		if (stale) return setError(t("Some cells changed since this suggestion was made. Ask for a new one."));
		if (!wb.commit(ops, "Assistant: " + proposal.summary.slice(0, 120), "do", proposal.id)) return;
		setError("");
		setApplying(true);
	};

	return (
		<div className="space-y-4 px-4 pb-4 pt-3">
			{error && <Alert tone="danger" role="alert">{error}</Alert>}
			{items && focus && !items.some((item) => item.id === focus) && <p className="text-sm text-fg-muted">{t("This suggestion is no longer available.")}</p>}
			{!items ? <Skeleton className="h-12" /> : items.length === 0 ? !focus && <p className="text-sm text-fg-muted">{t("Nothing to review.")}</p> : (
				<Select density="compact" value={chosen ?? ""} disabled={applying} onChange={(event) => { setChosen(event.target.value); setSkip(new Set()); }} aria-label={t("Suggestion")}>
					<option value="" disabled>{t("Choose a suggestion")}</option>
					{items.map((item) => <option key={item.id} value={item.id}>{item.summary.slice(0, 60)}</option>)}
				</Select>
			)}
			{proposal && preview && (
				<div className="space-y-3">
					<p className="text-sm text-fg-body">{proposal.summary}</p>
					<ul className="max-h-72 divide-y divide-line overflow-auto rounded-lg border border-line text-xs">
						{preview.rows.map((row, index) => (
							<li key={row.ref} className="flex items-start gap-2 p-2">
								<Checkbox checked={!skip.has(index)} disabled={applying} onChange={(event) => setSkip((value) => { const next = new Set(value); if (event.target.checked) next.delete(index); else next.add(index); return next; })} aria-label={t("Include {cell}", { cell: row.ref })} />
								<div className="min-w-0 flex-1">
									<div className="font-medium">{row.ref}</div>
									<div className="truncate text-fg-muted">{row.before || t("(empty)")} → <span className="text-fg">{row.after}</span></div>
									{!skip.has(index) && row.after.startsWith("=") && <div className="text-fg-muted">{t("Result")}: {row.afterValue}</div>}
								</div>
							</li>
						))}
					</ul>
					{preview.downstream.length > 0 && (
						<div className="text-xs"><div className="font-medium">{t("Other results that change")}</div>{preview.downstream.map((row) => <div key={row.ref} className="text-fg-muted">{row.ref}: {row.before} → {row.after}</div>)}</div>
					)}
					<div className="flex gap-2">
						<Button size="sm" onClick={apply} disabled={applying || !wb.editable || skip.size === proposal.edits.length}>{t("Apply {n} changes", { n: proposal.edits.length - skip.size })}</Button>
						<Button size="sm" variant="outline" disabled={applying} onClick={() => {
							void sheetsApi(base + "/" + proposal.id, "DELETE").then(refresh).catch((failure) => setError(issueText(failure)));
						}}>{t("Dismiss")}</Button>
					</div>
					<p className="text-xs text-fg-muted">{t("Applying is one step you can undo.")}</p>
				</div>
			)}
		</div>
	);
}

