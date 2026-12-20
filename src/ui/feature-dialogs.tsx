"use client";
/* eslint-disable react-hooks/set-state-in-effect -- these effects load data or reset a form when a dialog opens */
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "@mailflare/plugin-sdk/ui";
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, Input, Select, Skeleton, Textarea } from "@mailflare/plugin-sdk/ui";
import { a1, cellId, parseRect, rectName, type Rect } from "../engine/address";
import { formatValue } from "../engine/format";
import { chartData, chartOptions } from "../model/chart";
import { usedExtent } from "../model/ops";
import { newId, newTab, nextTabName } from "../model/state";
import type { Chart, ChartKind, LegendPlace, Op, TabMeta } from "../model/types";
import { issueText, sheetsApi, useLocale, useT } from "./api";
import { ChartView } from "./chart-view";
import type { WorkbookApi } from "./use-workbook";

type Common = { open: boolean; onClose: () => void; wb: WorkbookApi; tab: TabMeta };

const KINDS: ChartKind[] = ["column", "bar", "line", "area", "pie", "donut", "scatter", "combo", "histogram"];
const KIND_LABEL: Record<ChartKind, string> = { column: "Column", bar: "Bar", line: "Line", area: "Area", pie: "Pie", donut: "Donut", scatter: "Scatter", combo: "Combo", histogram: "Histogram" };
const LEGENDS: LegendPlace[] = ["bottom", "top", "left", "right", "none"];
const LEGEND_LABEL: Record<LegendPlace, string> = { bottom: "Bottom", top: "Top", left: "Left", right: "Right", none: "None" };

function readBound(text: string): number | undefined {
	const trimmed = text.trim();
	if (!trimmed) return undefined;
	const value = Number(trimmed);
	return Number.isFinite(value) ? value : undefined;
}

export function ChartDialog({ open, onClose, wb, tab, rect, chart }: Common & { rect: Rect; chart: Chart | null }) {
	const t = useT();
	const [pane, setPane] = useState<"setup" | "customize">("setup");
	const [kind, setKind] = useState<ChartKind>("column");
	const [title, setTitle] = useState("");
	const [subtitle, setSubtitle] = useState("");
	const [range, setRange] = useState("");
	const [header, setHeader] = useState(true);
	const [byRow, setByRow] = useState(false);
	const [stack, setStack] = useState<"none" | "stack" | "percent">("none");
	const [legend, setLegend] = useState<LegendPlace>("bottom");
	const [smooth, setSmooth] = useState(false);
	const [step, setStep] = useState(false);
	const [labels, setLabels] = useState(false);
	const [grid, setGrid] = useState(true);
	const [dual, setDual] = useState(false);
	const [xTitle, setXTitle] = useState("");
	const [yTitle, setYTitle] = useState("");
	const [yMin, setYMin] = useState("");
	const [yMax, setYMax] = useState("");

	useEffect(() => {
		if (!open) return;
		setPane("setup");
		setKind(chart?.kind ?? "column");
		setTitle(chart?.title ?? "");
		setSubtitle(chart?.subtitle ?? "");
		setRange(rectName(chart?.rect ?? rect));
		setHeader(chart?.header ?? true);
		setByRow(chart?.byRow ?? false);
		setStack(chart?.percent ? "percent" : chart?.stacked ? "stack" : "none");
		setLegend(chart?.legend ?? "bottom");
		setSmooth(!!chart?.smooth);
		setStep(!!chart?.step);
		setLabels(!!chart?.labels);
		setGrid(chart?.grid !== false);
		setDual(!!chart?.dual);
		setXTitle(chart?.xTitle ?? "");
		setYTitle(chart?.yTitle ?? "");
		setYMin(chart?.yMin === undefined ? "" : String(chart.yMin));
		setYMax(chart?.yMax === undefined ? "" : String(chart.yMax));
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, chart]);

	const parsed = parseRect(range);
	const minBound = readBound(yMin);
	const maxBound = readBound(yMax);
	const boundsInvalid = (yMin.trim() !== "" && minBound === undefined) || (yMax.trim() !== "" && maxBound === undefined) || (minBound !== undefined && maxBound !== undefined && minBound >= maxBound);
	const stackable = kind === "column" || kind === "bar" || kind === "area";
	const draft: Chart | null = parsed ? chartOptions({
		id: chart?.id ?? "preview", rect: parsed, kind, header, byRow, at: chart?.at ?? { r: parsed.r1, c: parsed.c2 + 2 },
		w: Math.min(chart?.w ?? 420, 460), h: Math.min(chart?.h ?? 260, 280),
		title: title.trim(), subtitle: subtitle.trim(), stacked: stack !== "none", percent: stack === "percent", legend, smooth, step, labels, grid, dual,
		xTitle: xTitle.trim(), yTitle: yTitle.trim(), yMin: minBound, yMax: maxBound,
	}) : null;
	const data = useMemo(() => (open && draft && wb.engine ? chartData(draft, (r, c) => wb.engine!.calc.get(tab.id, r, c)) : null), [draft?.rect, kind, header, byRow, open]); // eslint-disable-line react-hooks/exhaustive-deps

	const save = () => {
		if (!draft || boundsInvalid) return;
		const next = chartOptions({ ...draft, id: chart?.id ?? newId("ch"), w: chart?.w ?? 420, h: chart?.h ?? 260 });
		const list = tab.charts ?? [];
		wb.commit([{ k: "tabMeta", id: tab.id, patch: { charts: chart ? list.map((item) => (item.id === chart.id ? next : item)) : [...list, next] } }], chart ? t("Edit chart") : t("Add chart"));
		onClose();
	};

	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader><DialogTitle>{chart ? t("Edit chart") : t("Add chart")}</DialogTitle><DialogDescription>{t("The chart follows the cells it reads from.")}</DialogDescription></DialogHeader>
				<div className="grid gap-4 sm:grid-cols-2">
					<div className="space-y-3">
						<div className="flex gap-1">
							<Button type="button" size="sm" variant={pane === "setup" ? "default" : "outline"} onClick={() => setPane("setup")}>{t("Setup")}</Button>
							<Button type="button" size="sm" variant={pane === "customize" ? "default" : "outline"} onClick={() => setPane("customize")}>{t("Customize")}</Button>
						</div>
						{pane === "setup" ? (
							<>
								<Field htmlFor="chart-kind" label={t("Chart type")}>
									<Select density="compact" id="chart-kind" value={kind} onChange={(event) => setKind(event.target.value as ChartKind)}>{KINDS.map((item) => <option key={item} value={item}>{t(KIND_LABEL[item])}</option>)}</Select>
								</Field>
								{kind === "combo" && <p className="text-xs text-fg-muted">{t("The last series is drawn as a line.")}</p>}
								{kind === "histogram" && <p className="text-xs text-fg-muted">{t("Counts how many values fall in each interval.")}</p>}
								<Field htmlFor="chart-range" label={t("Data range")}><Input id="chart-range" value={range} onChange={(event) => setRange(event.target.value)} aria-invalid={!parsed} /></Field>
								<div className="flex flex-col gap-2 text-sm">
									<label className="flex items-center gap-2"><Checkbox checked={header} onChange={(event) => setHeader(event.target.checked)} />{t("Use the first row and column as labels")}</label>
									<label className="flex items-center gap-2"><Checkbox checked={byRow} onChange={(event) => setByRow(event.target.checked)} />{t("Switch rows / columns")}</label>
								</div>
								{stackable && (
									<Field htmlFor="chart-stack" label={t("Stacking")}>
										<Select density="compact" id="chart-stack" value={stack} onChange={(event) => setStack(event.target.value as typeof stack)}>
											<option value="none">{t("None")}</option>
											<option value="stack">{t("Stacked")}</option>
											<option value="percent">{t("100% stacked")}</option>
										</Select>
									</Field>
								)}
							</>
						) : (
							<>
								<Field htmlFor="chart-title" label={t("Chart title")}><Input id="chart-title" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} /></Field>
								<Field htmlFor="chart-subtitle" label={t("Subtitle")}><Input id="chart-subtitle" value={subtitle} maxLength={160} onChange={(event) => setSubtitle(event.target.value)} /></Field>
								<Field htmlFor="chart-xtitle" label={t("Horizontal axis title")}><Input id="chart-xtitle" value={xTitle} maxLength={80} onChange={(event) => setXTitle(event.target.value)} /></Field>
								<Field htmlFor="chart-ytitle" label={t("Vertical axis title")}><Input id="chart-ytitle" value={yTitle} maxLength={80} onChange={(event) => setYTitle(event.target.value)} /></Field>
								<Field htmlFor="chart-legend" label={t("Legend")}>
									<Select density="compact" id="chart-legend" value={legend} onChange={(event) => setLegend(event.target.value as LegendPlace)}>{LEGENDS.map((item) => <option key={item} value={item}>{t(LEGEND_LABEL[item])}</option>)}</Select>
								</Field>
								<div className="flex flex-col gap-2 text-sm">
									<label className="flex items-center gap-2"><Checkbox checked={labels} onChange={(event) => setLabels(event.target.checked)} />{t("Data labels")}</label>
									{kind !== "pie" && kind !== "donut" && <label className="flex items-center gap-2"><Checkbox checked={grid} onChange={(event) => setGrid(event.target.checked)} />{t("Gridlines")}</label>}
									{(kind === "line" || kind === "area") && <label className="flex items-center gap-2"><Checkbox checked={smooth} onChange={(event) => setSmooth(event.target.checked)} />{t("Smooth")}</label>}
									{(kind === "line" || kind === "area") && <label className="flex items-center gap-2"><Checkbox checked={step} onChange={(event) => setStep(event.target.checked)} />{t("Stepped")}</label>}
									{kind === "combo" && <label className="flex items-center gap-2"><Checkbox checked={dual} onChange={(event) => setDual(event.target.checked)} />{t("Line on the right axis")}</label>}
								</div>
								{kind !== "pie" && kind !== "donut" && (
									<div className="grid grid-cols-2 gap-3">
										<Field htmlFor="chart-ymin" label={t("Vertical minimum")}><Input id="chart-ymin" value={yMin} onChange={(event) => setYMin(event.target.value)} aria-invalid={boundsInvalid} /></Field>
										<Field htmlFor="chart-ymax" label={t("Vertical maximum")}><Input id="chart-ymax" value={yMax} onChange={(event) => setYMax(event.target.value)} aria-invalid={boundsInvalid} /></Field>
									</div>
								)}
							</>
						)}
					</div>
					<div className="flex min-h-40 items-center justify-center overflow-auto rounded-lg border border-line bg-surface">
						{draft && data ? <ChartView chart={draft} data={data} /> : <p className="p-6 text-sm text-fg-muted">{t("Type a range such as A1:C10.")}</p>}
					</div>
				</div>
				<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{t("Cancel")}</Button><Button onClick={save} disabled={!draft || boundsInvalid}>{chart ? t("Save") : t("Insert")}</Button></div>
			</DialogContent>
		</Dialog>
	);
}

const AGGREGATES = ["sum", "count", "avg", "min", "max"] as const;

export function PivotDialog({ open, onClose, wb, tab, rect, goToTab }: Common & { rect: Rect; goToTab: (id: string) => void }) {
	const t = useT();
	const [range, setRange] = useState("");
	const [rowField, setRowField] = useState(0);
	const [colField, setColField] = useState(-1);
	const [valueField, setValueField] = useState(1);
	const [agg, setAgg] = useState<(typeof AGGREGATES)[number]>("sum");

	useEffect(() => {
		if (!open || !wb.state) return;
		const single = rect.r1 === rect.r2 && rect.c1 === rect.c2;
		const cells = wb.state.data.get(tab.id);
		const extent = cells ? usedExtent(cells) : { rows: 1, cols: 1 };
		setRange(rectName(single ? { r1: 0, c1: 0, r2: Math.max(1, extent.rows - 1), c2: Math.max(0, extent.cols - 1) } : rect));
		setRowField(0);
		setColField(-1);
		setValueField(1);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open]);

	const area = parseRect(range);
	const headers = open && area ? Array.from({ length: area.c2 - area.c1 + 1 }, (_, j) => String(wb.engine?.calc.get(tab.id, area.r1, area.c1 + j) ?? "") || t("Column {n}", { n: j + 1 })) : [];
	const quoted = (text: string) => '"' + text.replace(/"/g, '""') + '"';
	const create = () => {
		if (!area || !wb.state) return;
		const sheet = "'" + tab.name.replace(/'/g, "''") + "'!";
		const formula = `=PIVOT(${sheet}${rectName(area)},${rowField + 1},${colField >= 0 ? colField + 1 : '""'},${valueField + 1},${quoted(agg)})`;
		const target = newTab(nextTabName(wb.state.doc, t("Pivot")));
		const ops: Op[] = [
			{ k: "tabAdd", meta: target, index: wb.state.doc.tabs.length },
			{ k: "set", tab: target.id, r: 0, c: 0, p: { i: formula }, prev: null },
		];
		if (wb.commit(ops, t("Add pivot table"))) goToTab(target.id);
		onClose();
	};
	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[480px]">
				<DialogHeader><DialogTitle>{t("Pivot table")}</DialogTitle><DialogDescription>{t("Adds a new tab that summarises this data and updates when it changes.")}</DialogDescription></DialogHeader>
				<div className="space-y-3">
					<Field htmlFor="pivot-range" label={t("Data, with a header row")}><Input id="pivot-range" value={range} onChange={(event) => setRange(event.target.value)} aria-invalid={!area} /></Field>
					{area && (
						<div className="grid grid-cols-2 gap-3">
							<Field htmlFor="pivot-rows" label={t("Rows")}><Select density="compact" id="pivot-rows" value={rowField} onChange={(event) => setRowField(Number(event.target.value))}>{headers.map((name, i) => <option key={i} value={i}>{name}</option>)}</Select></Field>
							<Field htmlFor="pivot-cols" label={t("Columns")}><Select density="compact" id="pivot-cols" value={colField} onChange={(event) => setColField(Number(event.target.value))}><option value={-1}>{t("None")}</option>{headers.map((name, i) => <option key={i} value={i}>{name}</option>)}</Select></Field>
							<Field htmlFor="pivot-value" label={t("Values")}><Select density="compact" id="pivot-value" value={valueField} onChange={(event) => setValueField(Number(event.target.value))}>{headers.map((name, i) => <option key={i} value={i}>{name}</option>)}</Select></Field>
							<Field htmlFor="pivot-agg" label={t("Summarise by")}><Select density="compact" id="pivot-agg" value={agg} onChange={(event) => setAgg(event.target.value as typeof agg)}>{AGGREGATES.map((item) => <option key={item} value={item}>{t(item)}</option>)}</Select></Field>
						</div>
					)}
					<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{t("Cancel")}</Button><Button onClick={create} disabled={!area || !wb.editable}>{t("Create")}</Button></div>
				</div>
			</DialogContent>
		</Dialog>
	);
}

export function ProtectDialog({ open, onClose, wb, tab, rect }: Common & { rect: Rect }) {
	const t = useT();
	const [note, setNote] = useState("");
	const owner = wb.meta.role === "owner";
	const locks = tab.locks ?? [];
	const commit = (next: typeof locks, label: string) => wb.commit([{ k: "tabMeta", id: tab.id, patch: { locks: next.length ? next : null } }], label);
	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[460px]">
				<DialogHeader><DialogTitle>{t("Protected ranges")}</DialogTitle><DialogDescription>{t("Only the owner can change cells in a protected range, or insert and delete rows and columns above and beside it.")}</DialogDescription></DialogHeader>
				<div className="space-y-3">
					{locks.length ? (
						<ul className="divide-y divide-line rounded-lg border border-line">
							{locks.map((lock) => (
								<li key={lock.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
									<span><span className="font-medium">{rectName(lock.rect)}</span>{lock.note && <span className="ml-2 text-fg-muted">{lock.note}</span>}</span>
									{owner && <Button size="sm" variant="ghost" onClick={() => commit(locks.filter((item) => item.id !== lock.id), t("Unprotect range"))}>{t("Remove")}</Button>}
								</li>
							))}
						</ul>
					) : <p className="text-sm text-fg-muted">{t("Nothing is protected on this tab.")}</p>}
					{owner ? (
						<>
							<Field htmlFor="lock-note" label={t("Note for others (optional)")}><Input id="lock-note" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} /></Field>
							<div className="flex justify-end"><Button onClick={() => { commit([...locks, { id: newId("lk"), rect, ...(note.trim() ? { note: note.trim() } : {}) }], t("Protect range")); setNote(""); }}>{t("Protect {range}", { range: rectName(rect) })}</Button></div>
						</>
					) : <Alert tone="warning">{t("Only the owner can change protected ranges.")}</Alert>}
				</div>
			</DialogContent>
		</Dialog>
	);
}

type Change = { tab: string; tabName: string; r: number; c: number; message: string; subject: string; before: string; after: string };

export function RefreshDialog({ open, onClose, wb, tab }: Common) {
	const t = useT();
	const [changes, setChanges] = useState<Change[] | null>(null);
	const [picked, setPicked] = useState<Set<number>>(new Set());
	const [info, setInfo] = useState({ unavailable: 0, scanned: 0 });
	const [error, setError] = useState("");

	useEffect(() => {
		if (!open) return;
		setChanges(null);
		setError("");
		sheetsApi<{ changes: Change[]; unavailable: number; scanned: number }>("/" + encodeURIComponent(wb.id) + "/refresh", "POST", {})
			.then((result) => { setChanges(result.changes); setPicked(new Set(result.changes.map((_c, i) => i))); setInfo({ unavailable: result.unavailable, scanned: result.scanned }); })
			.catch((failure) => { setError(issueText(failure)); setChanges([]); });
	}, [open, wb.id]);

	const apply = () => {
		const ops: Op[] = (changes ?? []).filter((_c, i) => picked.has(i)).map((change) => ({ k: "set", tab: change.tab, r: change.r, c: change.c, p: { i: change.after }, prev: change.before || null }));
		if (ops.length) wb.commit(ops, t("Refresh from mail"));
		onClose();
	};
	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader><DialogTitle>{t("Refresh from mail")}</DialogTitle><DialogDescription>{t("Reads the messages these values came from again. Nothing changes until you apply it.")}</DialogDescription></DialogHeader>
				{error && <Alert tone="danger" role="alert">{error}</Alert>}
				{changes === null ? <Skeleton className="h-24 w-full" /> : (
					<div className="space-y-3">
						{changes.length === 0 && !error && <p className="text-sm text-fg-muted">{info.scanned ? t("Everything still matches its message.") : t("No cells here came from mail.")}</p>}
						<ul className="max-h-72 space-y-2 overflow-auto">
							{changes.map((change, i) => (
								<li key={i} className="flex items-start gap-2 rounded-lg border border-line p-2 text-sm">
									<Checkbox checked={picked.has(i)} aria-label={a1(change.r, change.c)} onChange={(event) => setPicked((current) => { const next = new Set(current); if (event.target.checked) next.add(i); else next.delete(i); return next; })} />
									<span className="min-w-0"><span className="font-medium">{change.tabName} {a1(change.r, change.c)}</span>: <span className="text-fg-muted line-through">{change.before || t("empty")}</span> → <span>{change.after}</span><br /><span className="truncate text-xs text-fg-muted">{change.subject}</span></span>
								</li>
							))}
						</ul>
						{info.unavailable > 0 && <Alert tone="warning">{t("{n} source message(s) could not be opened.", { n: info.unavailable })}</Alert>}
						<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{t("Close")}</Button><Button onClick={apply} disabled={!picked.size || !wb.editable}>{t("Apply {n}", { n: picked.size })}</Button></div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

type Sender = { id: string; address: string };

export function MailMergeDialog({ open, onClose, wb, tab }: Common) {
	const t = useT();
	const locale = useLocale();
	const [senders, setSenders] = useState<Sender[] | null>(null);
	const [sender, setSender] = useState("");
	const [emailCol, setEmailCol] = useState(0);
	const [subject, setSubject] = useState("");
	const [text, setText] = useState("");
	const [confirm, setConfirm] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [result, setResult] = useState<{ sent: number; failed: { to: string; error: string }[] } | null>(null);

	useEffect(() => {
		if (!open) return;
		setConfirm(false);
		setResult(null);
		setError("");
		apiFetch("/api/mailboxes?view=senders").then((response) => response.json()).then((raw: unknown) => {
			const value = raw as { mailboxes?: { id: string; senderAddresses: string[] }[] };
			const list = (value.mailboxes ?? []).flatMap((mailbox) => mailbox.senderAddresses.slice(0, 1).map((address) => ({ id: mailbox.id, address })));
			setSenders(list);
			setSender((current) => current || (list[0] ? list[0].id + "|" + list[0].address : ""));
		}).catch(() => setSenders([]));
	}, [open]);

	const table = useMemo(() => {
		if (!open || !wb.state || !wb.engine) return { headers: [] as string[], rows: [] as string[][] };
		const cells = wb.state.data.get(tab.id);
		const extent = cells ? usedExtent(cells) : { rows: 0, cols: 0 };
		const text = (r: number, c: number) => formatValue(wb.engine!.calc.get(tab.id, r, c), { currency: wb.state!.doc.currency, locale }).text;
		const headers = Array.from({ length: extent.cols }, (_, c) => text(0, c) || a1(0, c).replace(/\d+/, ""));
		const rows: string[][] = [];
		for (let r = 1; r < Math.min(extent.rows, 2000); r += 1) {
			const row = headers.map((_h, c) => text(r, c));
			if (row.some((value) => value !== "")) rows.push(row);
		}
		return { headers, rows };
	}, [open, wb.state, wb.engine, tab.id, locale, wb.version]); // eslint-disable-line react-hooks/exhaustive-deps

	const fill = (template: string, row: string[]) => template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, name: string) => {
		const index = table.headers.findIndex((header) => header.toLowerCase() === name.toLowerCase());
		return index >= 0 ? row[index] : match;
	});
	const messages = table.rows.map((row) => ({ to: (row[emailCol] ?? "").trim(), subject: fill(subject, row).replace(/[\r\n]+/g, " "), body: fill(text, row) })).filter((message) => message.to !== "");
	const unknown = [...new Set([...(subject + text).matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map((match) => match[1]).filter((name) => !table.headers.some((header) => header.toLowerCase() === name.toLowerCase())))];
	const ready = messages.length > 0 && messages.length <= 100 && !!subject.trim() && !!text.trim() && !!sender && !unknown.length;

	const send = async () => {
		const [mailboxId, from] = sender.split("|");
		setBusy(true);
		setError("");
		try {
			setResult(await sheetsApi<{ sent: number; failed: { to: string; error: string }[] }>("/" + encodeURIComponent(wb.id) + "/merge", "POST", { mailboxId, from, confirm: true, messages }));
		} catch (failure) {
			setError(issueText(failure));
		}
		setBusy(false);
	};

	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[620px]">
				<DialogHeader><DialogTitle>{t("Mail merge")}</DialogTitle><DialogDescription>{t("Sends one separate message per row. The first row holds the column names; write {{Name}} to insert a column.")}</DialogDescription></DialogHeader>
				{error && <Alert tone="danger" role="alert">{error}</Alert>}
				{result ? (
					<div className="space-y-3">
						<Alert tone={result.failed.length ? "warning" : "success"} role="status">{t("Sent {n} message(s).", { n: result.sent })}</Alert>
						{result.failed.length > 0 && <ul className="text-sm text-danger">{result.failed.slice(0, 10).map((item) => <li key={item.to}>{item.to}: {item.error}</li>)}</ul>}
						<div className="flex justify-end"><Button onClick={onClose}>{t("Done")}</Button></div>
					</div>
				) : senders === null ? <Skeleton className="h-24 w-full" /> : (
					<div className="space-y-3">
						<div className="grid grid-cols-2 gap-3">
							<Field htmlFor="merge-from" label={t("Send from")}>
								<Select density="compact" id="merge-from" value={sender} onChange={(event) => setSender(event.target.value)}>{senders.map((item) => <option key={item.id + item.address} value={item.id + "|" + item.address}>{item.address}</option>)}</Select>
							</Field>
							<Field htmlFor="merge-col" label={t("Email addresses are in")}>
								<Select density="compact" id="merge-col" value={emailCol} onChange={(event) => setEmailCol(Number(event.target.value))}>{table.headers.map((name, i) => <option key={i} value={i}>{name}</option>)}</Select>
							</Field>
						</div>
						<Field htmlFor="merge-subject" label={t("Subject")}><Input id="merge-subject" value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} placeholder="Hello {{Name}}" /></Field>
						<Field htmlFor="merge-body" label={t("Message")}><Textarea id="merge-body" value={text} onChange={(event) => setText(event.target.value)} rows={6} /></Field>
						{unknown.length > 0 && <Alert tone="warning">{t("No column named {names}.", { names: unknown.map((name) => "“" + name + "”").join(", ") })}</Alert>}
						{messages.length > 100 && <Alert tone="warning">{t("A merge sends at most 100 messages. This sheet has {n} rows.", { n: messages.length })}</Alert>}
						{messages[0] && ready && (
							<div className="rounded-lg border border-line bg-surface-subtle p-3 text-sm">
								<p className="text-xs text-fg-muted">{t("Preview for {to}", { to: messages[0].to })}</p>
								<p className="font-medium">{messages[0].subject}</p>
								<p className="mt-1 whitespace-pre-wrap">{messages[0].body}</p>
							</div>
						)}
						<label className="flex items-center gap-2 text-sm"><Checkbox checked={confirm} onChange={(event) => setConfirm(event.target.checked)} />{t("I checked the preview. Send {n} message(s) now.", { n: messages.length })}</label>
						<div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{t("Cancel")}</Button><Button disabled={!ready || !confirm || busy} onClick={() => void send()}>{t("Send")}</Button></div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
