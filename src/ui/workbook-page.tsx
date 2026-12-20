"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Badge, Button, cn, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, easeEmphasized, Input, Skeleton, ToolbarButton, ToolbarDivider, zLayer } from "@mailflare/plugin-sdk/ui";
import { useAssistantPanel } from "@mailflare/plugin-sdk/host/components/agent/use-assistant-panel";
import { AppToaster } from "@mailflare/plugin-sdk/host/components/app-toaster";
import { ComposeProvider, useCompose } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { FloatingComposer } from "@mailflare/plugin-sdk/host/components/compose/floating-composer";
import { Clock, LockKeyhole, MessageCircle, Share2, Star, X } from "@mailflare/plugin-sdk/host/components/icons";
import { LicenseIndicator } from "@mailflare/plugin-sdk/host/components/license-indicator";
import { MailboxProvider, useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { MailboxSelector } from "@mailflare/plugin-sdk/host/components/mailbox-selector";
import { headerButtonClass } from "@mailflare/plugin-sdk/host/components/page-header-utils";
import { a1, cellId, MAX_COLS, MAX_ROWS, rectName } from "../engine/address";
import { typeOp } from "../model/edit";
import { usedExtent } from "../model/ops";
import { newTab, nextTabName } from "../model/state";
import type { Chart } from "../model/types";
import { issueText, sheetsApi, useT } from "./api";
import { ConditionDialog, FilterDialog, FindDialog, NamesDialog, ValidationDialog, type FilterSpec } from "./dialogs";
import { ChartDialog, MailMergeDialog, PivotDialog, ProtectDialog, RefreshDialog } from "./feature-dialogs";
import { FindInSheet } from "./find-in-sheet";
import { FormulaBar } from "./formula-bar";
import { namedRangeDestinations } from "./formula-bar-utils";
import { Grid } from "./grid";
import type { GridMenuTarget } from "./grid-context-menu-types";
import { type Editing, rectOfSel, single, type Sel } from "./grid-utils";
import type { SheetViewOptions } from "./menu-command-types";
import { ImageDialog, NamedFunctionsDialog } from "./workbook-feature-dialogs";
import type { ImageDialogRequest } from "./workbook-feature-dialog-types";
import { createWorkbookLinkDraft } from "./menu-command-utils";
import { CommentsPanel, HistoryPanel, ReviewPanel, ShareDialog } from "./panels";
import { TabBar } from "./tab-bar";
import { SheetsToolbar } from "./toolbar";
import { CellLinkDialog, FilterViewsDialog } from "./toolbar-dialogs";
import type { SheetDialog } from "./toolbar-types";
import { functionDestination, QUICK_FUNCTIONS, selectedFormula } from "./toolbar-utils";
import { useSheetReadiness } from "./use-sheet-readiness";
import { useWorkbook } from "./use-workbook";
import type { TabFilter, WorkbookPageProps } from "./workbook-page-types";

type Panel = "history" | "comments" | "review" | null;
const DRAWER_MS = 300;
type CommentRow = { id: string; tab: string; r: number; c: number; parent: string | null; authorId: string; author: string; body: string; resolved: boolean; at: number };
type Evidence = { subject: string; from: string; href: string; excerpt: { line: number; before: string[]; text: string; after: string[] } | null };

const ago = (saving: string) => saving;

export function WorkbookPage({ params }: WorkbookPageProps) {
	return (
		<MailboxProvider>
			<ComposeProvider>
				<Suspense fallback={<Skeleton className="m-8 h-96" />}><WorkbookScreen key={params.id} params={params} /></Suspense>
				<AppToaster />
				<FloatingComposer />
			</ComposeProvider>
		</MailboxProvider>
	);
}

function WorkbookScreen({ params: { id } }: WorkbookPageProps) {
	const t = useT();
	const review = useSearchParams().get("review");
	const wb = useWorkbook(id);
	const { selectedMailbox } = useSelectedMailbox();
	const { open: composerOpen, openDraftComposer } = useCompose();
	const creatingLinkDraft = useRef(false);
	const composerOpenRef = useRef(composerOpen);
	const [tabId, setTabId] = useState("");
	const [sel, setSel] = useState<Sel>(single(0, 0));
	const [gridMenu, setGridMenu] = useState<GridMenuTarget | null>(null);
	const [jumpSelection, setJumpSelection] = useState<Sel | null>(null);
	const [editing, setEditing] = useState<Editing | null>(null);
	const [draft, setDraft] = useState("");
	const [panel, setPanel] = useState<Panel>(null);
	const [shareOpen, setShareOpen] = useState(false);
	const [drawerPanel, setDrawerPanel] = useState<Panel>(null);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [dialog, setDialog] = useState<SheetDialog | null>(null);
	const [findQuery, setFindQuery] = useState("");
	const findInput = useRef<HTMLInputElement>(null);
	const [imageDialog, setImageDialog] = useState<ImageDialogRequest | null>(null);
	const filterFromViews = useRef(false);
	const [editChart, setEditChart] = useState<Chart | null>(null);
	const [comments, setComments] = useState<CommentRow[]>([]);
	const [evidence, setEvidence] = useState<Evidence | null>(null);
	const [tabFilter, setTabFilter] = useState<TabFilter | null>(null);
	const [title, setTitle] = useState("");
	const titleInput = useRef<HTMLInputElement>(null);
	const [zoom, setZoom] = useState(100);
	const [showGridlines, setShowGridlines] = useState(true);
	const [viewOptions, setViewOptions] = useState<SheetViewOptions>({ formulaBar: true, formulas: false, protectedRanges: true });
	const [historyRefresh, setHistoryRefresh] = useState(0);
	const [menusHidden, setMenusHidden] = useState(false);
	const [composeComment, setComposeComment] = useState(false);
	const commentInput = useRef<HTMLTextAreaElement>(null);
	const editRef = useRef<Editing | null>(null);
	const draftRef = useRef("");
	const grid = useRef<HTMLDivElement>(null);

	const tabs = wb.state?.doc.tabs ?? [];
	const tab = tabs.find((item) => item.id === tabId) ?? tabs.find((item) => !item.hidden) ?? tabs[0];
	const tabReady = useSheetReadiness(tab?.id);
	const filterSpec = tabFilter && tabFilter.tabId === tab?.id ? tabFilter.spec : null;
	const range = rectName(rectOfSel(sel));
	const assistant = useAssistantPanel(`max-md:fixed max-md:inset-y-0 max-md:right-0 ${zLayer.menu} bg-surface-subtle pt-3`, tab ? {
		label: `${wb.meta.title} · ${tab.name}!${range}`,
		text: `Current Sheets selection: workbookId=${id}, tab=${tab.id}, range=${range}. For questions about this selection, use read_sheet_range and calculate_in_sheet as needed. Suggest edits with propose_sheet_changes, then link to the review.`,
	} : undefined);
	const exitAssistantFullSize = assistant.exitFullSize;
	useEffect(() => { composerOpenRef.current = composerOpen; }, [composerOpen]);

	useEffect(() => {
		if (tab && tab.id !== tabId) setTabId(tab.id);
	}, [tab, tabId]);
	useEffect(() => {
		if (review) {
			exitAssistantFullSize?.();
			setPanel("review");
		}
	}, [review, exitAssistantFullSize]);
	useEffect(() => setTitle(wb.meta.title), [wb.meta.title]);
	useEffect(() => {
		document.title = (wb.meta.title || "Sheets") + " · Sheets";
	}, [wb.meta.title]);
	useEffect(() => {
		if (!tab) return;
		try {
			const raw = localStorage.getItem(`sheets-filter:${id}:${tab.id}`);
			setTabFilter({ tabId: tab.id, spec: raw ? (JSON.parse(raw) as FilterSpec) : null });
		} catch {
			setTabFilter({ tabId: tab.id, spec: null });
		}
	}, [id, tab?.id]); // eslint-disable-line react-hooks/exhaustive-deps

	const refreshComments = useCallback(() => {
		if (wb.status === "ready") void sheetsApi<CommentRow[]>("/" + encodeURIComponent(id) + "/comments").then(setComments).catch(() => undefined);
	}, [id, wb.status]);
	useEffect(refreshComments, [refreshComments]);
	useEffect(() => {
		if (panel && !assistant.covering) {
			setDrawerPanel(panel);
			let inner = 0;
			const outer = requestAnimationFrame(() => {
				inner = requestAnimationFrame(() => setDrawerOpen(true));
			});
			return () => {
				cancelAnimationFrame(outer);
				cancelAnimationFrame(inner);
			};
		}
		setDrawerOpen(false);
		const hide = window.setTimeout(() => setDrawerPanel(null), DRAWER_MS);
		return () => window.clearTimeout(hide);
	}, [panel, assistant.covering]);

	const saveFilter = (spec: FilterSpec | null) => {
		setTabFilter({ tabId: tab.id, spec });
		try {
			if (spec) localStorage.setItem(`sheets-filter:${id}:${tab.id}`, JSON.stringify(spec));
			else localStorage.removeItem(`sheets-filter:${id}:${tab.id}`);
		} catch { /* private mode */ }
	};

	const rows = useMemo(() => {
		if (!tabReady || !wb.state || !tab || !filterSpec) return null;
		const { rows: used } = usedExtent(wb.state.data.get(tab.id));
		const list = [0];
		for (let r = 1; r < Math.max(used, 1) + 100 && r < MAX_ROWS; r += 1) {
			const text = String(wb.engine!.calc.get(tab.id, r, filterSpec.col) ?? "");
			if (r < used && filterSpec.hidden.includes(text)) continue;
			list.push(r);
		}
		return list;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [wb.version, tab?.id, filterSpec, tabReady]);

	const commented = useMemo(() => new Set(comments.filter((item) => item.tab === tab?.id && !item.parent && !item.resolved).map((item) => cellId(item.r, item.c))), [comments, tab?.id]);
	const people = useMemo(() => wb.people.filter((person) => person.tab === tab?.id), [wb.people, tab?.id]);
	const focusGrid = useCallback(() => requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>("[role=grid]")?.focus({ preventScroll: true })), []);
	const { setCursor } = wb;
	const findTabId = tab?.id;
	const revealFindMatch = useCallback((r: number, c: number) => {
		if (!findTabId) return;
		const next = single(r, c);
		setSel(next);
		setJumpSelection(next);
		setCursor(findTabId, r, c);
	}, [findTabId, setCursor]);

	const startEdit = useCallback((initial?: string, bar = false, at = sel.a, incomplete?: string) => {
		if (!tabReady || !wb.editable || !tab) return;
		const original = wb.cell(tab.id, at.r, at.c)?.i ?? "";
		const next = { r: at.r, c: at.c, original, bar, incomplete };
		editRef.current = next;
		draftRef.current = initial ?? original;
		setEditing(next);
		setDraft(draftRef.current);
	}, [wb, tab, sel.a, tabReady]);

	const changeDraft = (text: string) => {
		draftRef.current = text;
		setDraft(text);
	};

	const finishEdit = useCallback((save: boolean, move: "down" | "right" | "left" | "up" | null = null) => {
		const current = editRef.current;
		if (!current || !tab) return;
		editRef.current = null;
		setEditing(null);
		const text = draftRef.current;
		if (save && text !== current.original && text !== current.incomplete) wb.commit([typeOp(tab.id, current.r, current.c, text, wb.cell(tab.id, current.r, current.c))], t("Edit {cell}", { cell: a1(current.r, current.c) }));
		if (move) {
			const dr = move === "down" ? 1 : move === "up" ? -1 : 0;
			const dc = move === "right" ? 1 : move === "left" ? -1 : 0;
			const r = Math.max(0, Math.min(MAX_ROWS - 1, current.r + dr));
			const c = Math.max(0, Math.min(MAX_COLS - 1, current.c + dc));
			setSel(single(r, c));
			wb.setCursor(tab.id, r, c);
		}
		focusGrid();
	}, [wb, tab, t, focusGrid]);
	const setViewOption = useCallback((option: keyof SheetViewOptions, shown: boolean) => {
		if (option === "formulaBar" && !shown && editRef.current?.bar) finishEdit(true);
		setViewOptions((current) => ({ ...current, [option]: shown }));
	}, [finishEdit]);

	if (wb.status === "loading" || !wb.state || !tab) {
		return wb.status === "error" ? (
			<div className="mx-auto max-w-lg space-y-4 p-8">
				<Alert tone="danger" role="alert">{wb.error}</Alert>
				<Button asChild variant="outline"><Link href="/sheets">{t("Back to Sheets")}</Link></Button>
			</div>
		) : <div className="space-y-3 p-8"><Skeleton className="h-8 w-64" /><Skeleton className="h-96" /></div>;
	}

	const active = tabReady ? wb.cell(tab.id, sel.a.r, sel.a.c) : undefined;
	const value = tabReady ? wb.engine!.calc.get(tab.id, sel.a.r, sel.a.c) : null;

	const showSource = async () => {
		try {
			setEvidence(await sheetsApi<Evidence>("/" + encodeURIComponent(id) + "/evidence", "POST", { tab: tab.id, r: sel.a.r, c: sel.a.c }));
		} catch (failure) {
			wb.setNotice(issueText(failure));
		}
	};

	const status = wb.saving === "saving" ? t("Saving…") : wb.saving === "error" ? t("Offline — retrying") : t("Saved");
	const toggle = (next: Panel) => {
		if (next === "comments") setComposeComment(false);
		setPanel((current) => (current === next ? null : next));
	};
	const selectTab = (next: string) => {
		finishEdit(true);
		setGridMenu(null);
		setTabId(next);
		setSel(single(0, 0));
	};
	const addTab = () => {
		if (!wb.state || !wb.editable) return;
		const doc = wb.state.doc;
		const next = newTab(nextTabName(doc));
		if (wb.commit([{ k: "tabAdd", meta: next, index: doc.tabs.length }], "Add tab")) selectTab(next.id);
	};
	const openComment = () => {
		finishEdit(true);
		setComposeComment(true);
		setPanel("comments");
		requestAnimationFrame(() => commentInput.current?.focus());
	};
	const insertFunction = (name: string) => {
		if (!tabReady) return;
		finishEdit(true);
		const range = rectOfSel(sel);
		const occupied = (r: number, c: number) => {
			const cell = wb.cell(tab.id, r, c);
			return cell?.i !== undefined || !!cell?.image || wb.engine!.calc.get(tab.id, r, c) !== null;
		};
		const blank = range.r1 === range.r2 && range.c1 === range.c2 && !occupied(sel.a.r, sel.a.c);
		const at = blank ? sel.a : functionDestination(range, wb.state!.data.get(tab.id)!, tab, rows, occupied);
		if (!at) return wb.setNotice(t("Select a blank cell for the function."));
		const prefix = `=${name}(`;
		const formula = !blank && QUICK_FUNCTIONS.includes(name) ? selectedFormula(name, range) : prefix;
		const target = single(at.r, at.c);
		setSel(target);
		setJumpSelection(target);
		wb.setCursor(tab.id, at.r, at.c);
		requestAnimationFrame(() => startEdit(formula, false, at, prefix));
	};
	const openToolbarDialog = (next: SheetDialog) => {
		finishEdit(true);
		if (next === "chart") setEditChart(null);
		setDialog(next);
		if (next === "findInSheet") {
			setGridMenu(null);
			requestAnimationFrame(() => {
				findInput.current?.focus({ preventScroll: true });
				findInput.current?.select();
			});
		}
	};
	const closeFind = () => {
		setDialog(null);
		focusGrid();
	};
	const emailLink = selectedMailbox && selectedMailbox.permission !== "read_only" && !composerOpen ? async () => {
		if (creatingLinkDraft.current) return;
		creatingLinkDraft.current = true;
		try {
			const draftId = await createWorkbookLinkDraft(wb, selectedMailbox);
			if (composerOpenRef.current) wb.setNotice(t("The workbook link was saved in Drafts."));
			else openDraftComposer(draftId);
		} catch (failure) {
			wb.setNotice(issueText(failure));
		} finally {
			creatingLinkDraft.current = false;
		}
	} : undefined;

	return (
		<div className="flex h-dvh min-h-0 flex-col overflow-hidden overscroll-none bg-surface text-fg">
			{!menusHidden && <header className="flex shrink-0 items-center gap-3 bg-surface-subtle px-3 pt-1">
				<Link href="/sheets" aria-label={t("Back to Sheets")} className="shrink-0"><img src="/app-icons/sheets.png" alt="" className="size-10" /></Link>
				<div className="flex min-w-0 flex-col">
					<div className="flex min-w-0 items-center gap-1">
						<div className="grid w-fit min-w-0 max-w-full overflow-hidden">
						<span aria-hidden className="invisible col-start-1 row-start-1 min-w-8 whitespace-pre border border-transparent px-1 pr-2 text-lg font-medium">{title || " "}</span>
						<Input
							ref={titleInput}
							aria-label={t("Sheet title")}
							className="col-start-1 row-start-1 h-8 w-0 min-w-full border-transparent px-1 text-lg font-medium shadow-none hover:border-line"
							value={title}
							readOnly={!wb.editable}
							onChange={(event) => setTitle(event.target.value)}
							onBlur={() => { const next = title.trim(); if (next && next !== wb.meta.title) void wb.settings({ title: next }); else setTitle(wb.meta.title); }}
							onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
						/>
						</div>
						{wb.meta.role === "owner" && <ToolbarButton label={wb.meta.starred ? t("Remove star") : t("Star")} icon={<Star className={"size-4 " + (wb.meta.starred ? "fill-current text-warning" : "")} />} onClick={() => void wb.settings({ starred: !wb.meta.starred })} />}
						<span role="status" className="px-1 text-xs text-fg-muted">{ago(status)}</span>
						{wb.meta.role !== "owner" && <Badge>{t(wb.meta.role)}</Badge>}
					</div>
				</div>
				<div className="ml-auto flex items-center gap-1">
					{wb.people.slice(0, 4).map((person) => <Badge key={person.userId} title={person.name}>{person.name.slice(0, 2).toUpperCase()}</Badge>)}
					<ToolbarButton label={t("History")} icon={<Clock className="size-5" />} className={headerButtonClass} onClick={() => toggle("history")} />
					<ToolbarButton label={t("Comments")} icon={<MessageCircle className="size-5" />} className={headerButtonClass} onClick={() => toggle("comments")} />
					<Button size="sm" className="ml-1 rounded-full px-5" onClick={() => setShareOpen(true)}>{wb.meta.role === "owner" ? <LockKeyhole className="size-4" /> : <Share2 className="size-4" />}{t("Share")}</Button>
					<ToolbarDivider />
					<LicenseIndicator />
					{assistant.button}
					<MailboxSelector />
				</div>
			</header>}
			{wb.meta.trashed && (
				<Alert tone="warning" role="status" className="m-2 flex items-center justify-between">
					<span>{t("This sheet is in the trash.")}</span>
					{wb.meta.role === "owner" && <Button size="sm" variant="outline" onClick={() => void wb.settings({ trashed: false })}>{t("Restore")}</Button>}
				</Alert>
			)}
			{wb.conflicts.map((conflict) => (
				<Alert key={conflict.tab + conflict.r + ":" + conflict.c} tone="warning" role="alert" className="m-2 flex flex-wrap items-center justify-between gap-2">
					<span>{t("{cell} was changed by someone else at the same time. Yours: “{mine}”. Theirs: “{theirs}”.", { cell: a1(conflict.r, conflict.c), mine: conflict.mine ?? "", theirs: conflict.theirs?.i ?? "" })}</span>
					<span className="flex gap-2"><Button size="sm" variant="outline" onClick={() => wb.resolveConflict(conflict, false)}>{t("Keep theirs")}</Button><Button size="sm" onClick={() => wb.resolveConflict(conflict, true)}>{t("Keep mine")}</Button></span>
				</Alert>
			))}
			<div className="flex min-h-0 min-w-0 flex-1">
			<div className={assistant.covering ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"}>
			<SheetsToolbar
				wb={wb} tab={tab} sel={sel} setSel={setSel}
				open={openToolbarDialog}
				hasFilter={!!filterSpec} clearFilter={() => saveFilter(null)} focusGrid={focusGrid}
				gridMenu={tabReady && !assistant.covering && gridMenu?.tabId === tab.id ? gridMenu : null} closeGridMenu={() => setGridMenu(null)}
				zoom={zoom} setZoom={setZoom} showGridlines={showGridlines} setShowGridlines={setShowGridlines}
				addTab={addTab}
				renameWorkbook={() => { titleInput.current?.focus(); titleInput.current?.select(); }}
				openHistory={() => setPanel("history")}
				openShare={() => setShareOpen(true)}
				openComment={openComment}
				insertFunction={insertFunction}
				menusHidden={menusHidden}
				setMenusHidden={setMenusHidden}
				viewOptions={viewOptions}
				setViewOption={setViewOption}
				showComments={() => { setComposeComment(false); setPanel("comments"); }}
				selectTab={selectTab}
				onVersionNamed={() => { setHistoryRefresh((current) => current + 1); setPanel("history"); }}
				onShowMailSource={active?.src ? () => void showSource() : undefined}
				onEmailLink={emailLink}
				onAsk={assistant.enabled ? assistant.openWithPrompt : undefined}
				onReview={() => setPanel("review")}
				openImage={(placement) => { finishEdit(true); setImageDialog({ placement, at: sel.a }); }}
			/>
			{viewOptions.formulaBar && <FormulaBar
				sel={sel}
				draft={draft}
				editing={!!editing}
				readOnly={!wb.editable || !tabReady}
				hasSource={!!active?.src}
				display={active?.i ?? ""}
				setDraft={changeDraft}
				beginBar={() => { if (!editRef.current) startEdit(undefined, true); }}
				finish={(save, advance) => finishEdit(save, advance ? "down" : null)}
				namedRanges={namedRangeDestinations(wb.state.doc, tab)}
				manageNamedRanges={wb.editable ? () => setDialog("names") : undefined}
				jumpTo={(next, target = tab.id) => {
					finishEdit(true);
					setTabId(target);
					setSel(next);
					setJumpSelection(next);
					wb.setCursor(target, next.f.r, next.f.c);
					focusGrid();
				}}
				showSource={() => void showSource()}
				summarize={assistant.enabled ? () => assistant.openWithPrompt(t("Summarize the selected cells.")) : undefined}
			/>}
			<div ref={grid} className="flex min-h-0 min-w-0 flex-1">
				<div className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col">
					{dialog === "findInSheet" && <FindInSheet wb={wb} tabId={tab.id} rows={rows} ready={tabReady} inputRef={findInput} query={findQuery} setQuery={setFindQuery} goTo={revealFindMatch} onClose={closeFind} onReplace={() => setDialog("find")} />}
					<div className="flex min-h-0 flex-1 flex-col" style={zoom === 100 ? undefined : { zoom: zoom / 100 }}>
					<Grid wb={wb} tab={tab} sel={sel} setSel={setSel} editing={editing} draft={draft} setDraft={changeDraft} startEdit={(initial) => startEdit(initial)} finishEdit={finishEdit} rows={rows} pending={!tabReady} revealSelection={sel === jumpSelection} showGridlines={showGridlines} showFormulas={viewOptions.formulas} showProtectedRanges={viewOptions.protectedRanges} zoom={zoom} commented={commented} people={people} onGridMenu={setGridMenu} onFind={() => openToolbarDialog("findInSheet")} onEditChart={(chart) => { setEditChart(chart); setDialog("chart"); }} onEditImage={(image) => setImageDialog({ placement: "floating", at: image.at, existing: image })} />
					</div>
					<TabBar
						wb={wb} active={tab.id} select={selectTab} addTab={addTab}
						selection={sel}
						selectionStatus={a1(sel.a.r, sel.a.c) + (value !== null && typeof value === "object" ? " · " + String(value) : "")}
					/>
				</div>
				{drawerPanel && !assistant.covering && (
					<div className={cn("shrink-0 overflow-hidden transition-[width] duration-300 motion-reduce:transition-none", easeEmphasized, drawerOpen ? "w-80" : "w-0")}>
						<aside className={cn("flex h-full w-80 flex-col border-l border-line bg-surface transition-transform duration-300 motion-reduce:transition-none", easeEmphasized)} style={{ transform: drawerOpen ? "translateX(0)" : "translateX(100%)" }} aria-label={drawerPanel} aria-hidden={!drawerOpen}>
							<div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3">
								<h2 className="min-w-0 truncate text-sm font-medium text-fg">{drawerPanel === "history" ? t("Version history") : drawerPanel === "comments" ? t("Comments on {cell}", { cell: a1(sel.a.r, sel.a.c) }) : t("Suggestions to review")}</h2>
								<ToolbarButton label={t("Close panel")} icon={<X className="size-4" />} onClick={() => setPanel(null)} />
							</div>
							<div className="min-h-0 flex-1 overflow-auto">
								{drawerPanel === "history" && <HistoryPanel key={historyRefresh} wb={wb} id={id} />}
								{drawerPanel === "comments" && <CommentsPanel wb={wb} id={id} tab={tab} sel={sel} comments={comments} refresh={refreshComments} inputRef={commentInput} compose={composeComment} onComposeDone={() => setComposeComment(false)} />}
								{drawerPanel === "review" && <ReviewPanel key={review ?? "suggestions"} wb={wb} id={id} focus={review} />}
							</div>
						</aside>
					</div>
				)}
			</div>
			</div>
			{assistant.panel}
			</div>
			{shareOpen && <ShareDialog wb={wb} id={id} onClose={() => setShareOpen(false)} />}
			{dialog === "namedFunctions" && <NamedFunctionsDialog wb={wb} tab={tab} onClose={() => setDialog(null)} />}
			{imageDialog && <ImageDialog wb={wb} tab={tab} request={imageDialog} onClose={() => setImageDialog(null)} />}
			<ChartDialog open={dialog === "chart"} onClose={() => setDialog(null)} wb={wb} tab={tab} rect={rectOfSel(sel)} chart={editChart} />
			<PivotDialog open={dialog === "pivot"} onClose={() => setDialog(null)} wb={wb} tab={tab} rect={rectOfSel(sel)} goToTab={setTabId} />
			<ProtectDialog open={dialog === "protect"} onClose={() => setDialog(null)} wb={wb} tab={tab} rect={rectOfSel(sel)} />
			<RefreshDialog open={dialog === "refresh"} onClose={() => setDialog(null)} wb={wb} tab={tab} />
			<MailMergeDialog open={dialog === "merge"} onClose={() => setDialog(null)} wb={wb} tab={tab} />
			<FindDialog open={dialog === "find"} onClose={closeFind} wb={wb} tab={tab} query={findQuery} setQuery={setFindQuery} goTo={revealFindMatch} />
			<ValidationDialog open={dialog === "validation"} onClose={() => setDialog(null)} wb={wb} tab={tab} rect={rectOfSel(sel)} />
			<ConditionDialog open={dialog === "condition"} onClose={() => setDialog(null)} wb={wb} tab={tab} rect={rectOfSel(sel)} />
			<NamesDialog open={dialog === "names"} onClose={() => setDialog(null)} wb={wb} tab={tab} rect={rectOfSel(sel)} />
			{(dialog === "filter" || dialog === "editFilter") && <FilterDialog open onClose={() => {
				setDialog(filterFromViews.current ? "filterViews" : null);
				filterFromViews.current = false;
			}} wb={wb} tab={tab} col={dialog === "editFilter" ? filterSpec?.col ?? sel.a.c : sel.a.c} spec={filterSpec} setSpec={saveFilter} />}
			{dialog === "filterViews" && <FilterViewsDialog storageKey={`sheets-filter-views:${id}:${tab.id}`} current={filterSpec} onClose={() => setDialog(null)} onApply={(spec) => { saveFilter(spec); setDialog(null); focusGrid(); }} onConfigure={() => { filterFromViews.current = true; setDialog("filter"); }} />}
			{dialog === "link" && <CellLinkDialog cell={active} onClose={() => { setDialog(null); focusGrid(); }} onSave={(link, label) => {
				const { r, c } = sel.a;
				const op = { k: "set" as const, tab: tab.id, r, c, p: { link, ...(label !== undefined && { i: label.startsWith("=") ? "'" + label : label }) }, prev: active?.i ?? null };
				if (wb.commit([op], link ? t("Insert link") : t("Remove link"))) { setDialog(null); focusGrid(); }
			}} />}
			<Dialog open={!!evidence} onOpenChange={(open) => !open && setEvidence(null)}>
				<DialogContent className="sm:max-w-[520px]">
					<DialogHeader><DialogTitle>{evidence?.subject || t("Source message")}</DialogTitle><DialogDescription>{evidence?.from}</DialogDescription></DialogHeader>
					{evidence?.excerpt ? (
						<pre className="whitespace-pre-wrap rounded-lg bg-surface-muted p-3 text-sm">{[...evidence.excerpt.before, evidence.excerpt.text, ...evidence.excerpt.after].join("\n")}</pre>
					) : <p className="text-sm text-fg-muted">{t("The message no longer has this line.")}</p>}
					{evidence && <Button asChild variant="outline"><a href={evidence.href}>{t("Open in Mail")}</a></Button>}
				</DialogContent>
			</Dialog>
		</div>
	);
}
