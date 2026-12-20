"use client";

import { useRef, useState, type RefObject } from "react";
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, Input, Select, Textarea } from "@mailflare/plugin-sdk/ui";
import { a1, cellId, colName, rectArea, rectName } from "../engine/address";
import { FUNCTION_NAMES } from "../engine/functions";
import { parseInput } from "../engine/input";
import { IMPORT_ACCEPT } from "../formats/accept";
import { sortOps, typeOp } from "../model/edit";
import { overlaps } from "../model/formatting";
import { alternatingFillOps, pasteRangeRules, splitTextOps } from "../model/menu-edits";
import type { CellColour } from "../model/formatting-types";
import type { Validation } from "../model/types";
import { issueText, sheetsApi, useT } from "./api";
import type { WorkbookImport } from "./import-types";
import { saveImportNotice, uploadWorkbook } from "./import-utils";
import type { SheetMenuDialogProps } from "./menu-command-types";
import { columnStats, createMenuWorkbook, nameCurrentVersion, SHEET_EMOJI, SHEET_SHORTCUTS, splitDestinationOccupied } from "./menu-command-utils";
import { workbookHref } from "./recent-utils";
import { SHEET_CURRENCIES } from "./toolbar-utils";

export function SheetCommandDialog(props: SheetMenuDialogProps) {
	const { action, onClose } = props;
	const t = useT();
	const pending = useRef(false);
	const titles = {
		new: "New workbook", copy: "Make a copy", import: "Import workbook", version: "Name current version", details: "Workbook details", settings: "Workbook settings",
		note: "Cell note", dropdown: "Insert dropdown", emoji: "Insert emoji", spelling: "Check spelling", sort: "Sort range options", split: "Split text to columns",
		alternating: "Alternating colors", statistics: "Column statistics", shortcuts: "Keyboard shortcuts", functions: "Function list", help: "Sheets help",
	};
	return (
		<Dialog open onOpenChange={(open) => { if (!open && !pending.current) onClose(); }}>
			<DialogContent>
				<DialogHeader><DialogTitle>{t(titles[action])}</DialogTitle></DialogHeader>
				{(action === "new" || action === "copy" || action === "version") && <NameForm {...props} pending={pending} />}
				{action === "import" && <ImportForm {...props} pending={pending} />}
				{action === "details" && <WorkbookDetails {...props} />}
				{action === "settings" && <WorkbookSettings {...props} />}
				{action === "note" && <NoteForm {...props} />}
				{action === "dropdown" && <DropdownForm {...props} />}
				{action === "emoji" && <EmojiPicker {...props} />}
				{action === "spelling" && <SpellingForm {...props} />}
				{action === "sort" && <SortForm {...props} />}
				{(action === "split" || action === "alternating") && <RangeForm {...props} />}
				{action === "statistics" && <ColumnStatistics {...props} />}
				{action === "functions" && <FunctionReference />}
				{action === "shortcuts" && <Shortcuts />}
				{action === "help" && <Help />}
			</DialogContent>
		</Dialog>
	);
}

function WorkbookSettings({ selection: { wb }, onClose }: SheetMenuDialogProps) {
	const t = useT();
	const current = wb.state!.doc.currency ?? "USD";
	const [currency, setCurrency] = useState(current);
	const options = [...new Set([current, ...SHEET_CURRENCIES])];
	return (
		<form className="space-y-3" onSubmit={(event) => {
			event.preventDefault();
			if (!wb.editable || currency === current) return;
			if (wb.commit([{ k: "currency", code: currency }], t("Currency"))) onClose();
		}}>
			<Field htmlFor="sheets-menu-currency" label={t("Workbook currency")} hint={t("Used for cells formatted as currency.")}>
				<Select id="sheets-menu-currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
					{options.map((code) => <option key={code} value={code}>{code}</option>)}
				</Select>
			</Field>
			<Button type="submit" disabled={!wb.editable || currency === current}>{t("Save")}</Button>
		</form>
	);
}

function SortForm({ selection: { wb, tab, rect }, activeCell, onClose }: SheetMenuDialogProps) {
	const t = useT();
	const [column, setColumn] = useState(activeCell.c);
	const [descending, setDescending] = useState(false);
	const [header, setHeader] = useState(false);
	const [error, setError] = useState("");
	return (
		<form className="space-y-3" onSubmit={(event) => {
			event.preventDefault();
			if (!wb.editable) return;
			if (rectArea(rect) > 4000) return setError(t("Select 4,000 cells or fewer to sort at once."));
			if (tab.merges?.some((merge) => overlaps(merge.rect, rect))) return setError(t("Unmerge the selected cells before sorting."));
			const cells = wb.state!.data.get(tab.id)!;
			const rows = Array.from({ length: rect.r2 - rect.r1 + 1 }, (_, index) => rect.r1 + index);
			const adjacent = rows.some((r) => (rect.c1 > 0 && cells.get(cellId(r, rect.c1 - 1))?.i !== undefined) || cells.get(cellId(r, rect.c2 + 1))?.i !== undefined);
			if (adjacent && !window.confirm(t("There is data next to your selection that will not be sorted with it. Sort only the selection?"))) return;
			const changes = sortOps(tab.id, rect, column, descending, cells, wb.engine!.calc, header, true);
			if (!changes.length) return setError(t("The selected rows are already in order."));
			if (wb.commit(changes, t("Sort range"))) onClose();
		}}>
			<DialogDescription>{t("Sort the rows in {range}.", { range: rectName(rect) })}</DialogDescription>
			<Field htmlFor="sheets-sort-column" label={t("Sort by column")}>
				<Select id="sheets-sort-column" value={String(column)} onChange={(event) => setColumn(Number(event.target.value))}>
					{Array.from({ length: rect.c2 - rect.c1 + 1 }, (_, index) => rect.c1 + index).map((value) => <option key={value} value={value}>{colName(value)}</option>)}
				</Select>
			</Field>
			<Field htmlFor="sheets-sort-order" label={t("Sort order")}>
				<Select id="sheets-sort-order" value={descending ? "desc" : "asc"} onChange={(event) => setDescending(event.target.value === "desc")}>
					<option value="asc">{t("A to Z")}</option><option value="desc">{t("Z to A")}</option>
				</Select>
			</Field>
			<label className="flex items-center gap-2 text-sm"><Checkbox checked={header} onChange={(event) => setHeader(event.target.checked)} />{t("The first row is a header")}</label>
			{error && <Alert tone="warning" role="alert">{error}</Alert>}
			<Button type="submit" disabled={!wb.editable || rect.r2 - rect.r1 < (header ? 2 : 1)}>{t("Sort")}</Button>
		</form>
	);
}

function WorkbookDetails({ selection: { wb } }: SheetMenuDialogProps) {
	const t = useT();
	const details = [
		[t("Name"), wb.meta.title], [t("Access"), t(wb.meta.role)], [t("Saved revision"), wb.revision],
		[t("Sheets"), wb.state!.doc.tabs.length], [t("Currency"), wb.state!.doc.currency ?? "USD"],
	];
	return <dl className="divide-y divide-line text-sm">{details.map(([label, value]) => (
		<div key={label} className="flex justify-between gap-3 py-2"><dt className="text-fg-muted">{label}</dt><dd className="text-right">{value}</dd></div>
	))}</dl>;
}

function DropdownForm({ selection: { wb, tab, rect }, onClose }: SheetMenuDialogProps) {
	const t = useT();
	const [text, setText] = useState("");
	const [error, setError] = useState("");
	return (
		<form className="space-y-3" onSubmit={(event) => {
			event.preventDefault();
			if (!wb.editable) return;
			if (wb.meta.role !== "owner" && tab.locks?.some((item) => overlaps(item.rect, rect))) return setError(t("The selection includes a protected range."));
			const items = [...new Set(text.split(/[\n,]/).map((entry) => entry.trim()).filter(Boolean))];
			if (!items.length || items.length > 100 || items.some((item) => item.length > 300)) return setError(t("Enter 1 to 100 choices, each no longer than 300 characters."));
			try {
				const valid = pasteRangeRules<Validation>([{ id: "", kind: "list", rect, items }], tab.valid ?? [], rect, rect);
				if (wb.commit([{ k: "tabMeta", id: tab.id, patch: { valid } }], t("Insert dropdown"))) onClose();
			} catch (failure) {
				setError(t(issueText(failure)));
			}
		}}>
			<DialogDescription>{t("Applies to {range}.", { range: rectName(rect) })}</DialogDescription>
			<Field htmlFor="sheets-menu-dropdown" label={t("Choices, separated by commas or new lines")}>
				<Textarea id="sheets-menu-dropdown" value={text} onChange={(event) => setText(event.target.value)} />
			</Field>
			{error && <Alert tone="warning" role="alert">{error}</Alert>}
			<Button type="submit" disabled={!wb.editable || !text.trim()}>{t("Apply")}</Button>
		</form>
	);
}

function EmojiPicker({ activeCell: { r, c }, selection: { wb, tab }, onClose }: SheetMenuDialogProps) {
	const t = useT();
	const cell = wb.cell(tab.id, r, c);
	return (
		<>
			<DialogDescription>{t("Insert an emoji in {cell}.", { cell: a1(r, c) })}</DialogDescription>
			<div className="grid grid-cols-5 gap-2">{SHEET_EMOJI.map(([emoji, label]) => <Button key={emoji} variant="outline" aria-label={t(label)} title={t(label)} disabled={!wb.editable} onClick={() => {
				const input = cell?.i ?? "";
				const next = !parseInput(input).formula && input ? `${input} ${emoji}` : emoji;
				if (wb.commit([typeOp(tab.id, r, c, next, cell)], t("Insert emoji"))) onClose();
			}}>{emoji}</Button>)}</div>
		</>
	);
}

function SpellingForm({ activeCell: { r, c }, selection: { wb, tab }, onClose }: SheetMenuDialogProps) {
	const t = useT();
	const cell = wb.cell(tab.id, r, c);
	const [initial] = useState(() => typeof parseInput(cell?.i ?? "").value === "string" ? parseInput(cell?.i ?? "").value as string : "");
	const [text, setText] = useState(initial);
	return (
		<form className="space-y-3" onSubmit={(event) => {
			event.preventDefault();
			if (!wb.editable || initial === text) return;
			const raw = parseInput(text).value === text || !text ? text : "'" + text;
			if (wb.commit([typeOp(tab.id, r, c, raw, cell)], t("Correct spelling"))) onClose();
		}}>
			<DialogDescription>{t("Use your browser’s spelling suggestions to edit the text in {cell}.", { cell: a1(r, c) })}</DialogDescription>
			<Field htmlFor="sheets-menu-spelling" label={t("Cell text")}>
				<Textarea id="sheets-menu-spelling" spellCheck value={text} maxLength={9999} readOnly={!wb.editable} onChange={(event) => setText(event.target.value)} />
			</Field>
			<Button type="submit" disabled={!wb.editable || text === initial}>{t("Apply")}</Button>
		</form>
	);
}

function ImportForm({ selection: { wb }, pending: submitting }: SheetMenuDialogProps & { pending: RefObject<boolean> }) {
	const t = useT();
	const [file, setFile] = useState<File | null>(null);
	const [url, setUrl] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const fileInput = useRef<HTMLInputElement>(null);
	return (
		<form className="space-y-3" onSubmit={async (event) => {
			event.preventDefault();
			if (submitting.current || wb.saving !== "saved" || (!file && !url.trim())) return;
			submitting.current = true;
			setBusy(true);
			setError("");
			try {
				const result = file ? await uploadWorkbook(file, t("This file could not be imported.")) : await sheetsApi<WorkbookImport>("/import/google", "POST", { url: url.trim() });
				saveImportNotice(result);
				window.location.assign(workbookHref(result.id));
			} catch (failure) {
				setError(issueText(failure));
				submitting.current = false;
				setBusy(false);
			}
		}}>
			<DialogDescription>{t("Open a spreadsheet file or a Google Sheets link shared with anyone who has the link. The import opens as a new workbook.")}</DialogDescription>
			<Field htmlFor="sheets-menu-import-file" label={t("Spreadsheet file")}>
				<Input ref={fileInput} id="sheets-menu-import-file" type="file" accept={IMPORT_ACCEPT} disabled={busy || !!url.trim()} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
			</Field>
			<Field htmlFor="sheets-menu-import-url" label={t("Google Sheets link")}>
				<Input id="sheets-menu-import-url" type="url" maxLength={500} value={url} disabled={busy || !!file} onChange={(event) => setUrl(event.target.value)} />
			</Field>
			{file && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
				if (fileInput.current) fileInput.current.value = "";
				setFile(null);
			}}>{t("Clear file")}</Button>}
			{error && <Alert tone="warning" role="alert">{error}</Alert>}
			<Button type="submit" disabled={busy || wb.saving !== "saved" || (!file && !url.trim())}>{t("Import")}</Button>
		</form>
	);
}

function NoteForm({ activeCell: { r, c }, selection: { wb, tab }, onClose }: SheetMenuDialogProps) {
	const t = useT();
	const note = wb.cell(tab.id, r, c)?.note;
	const [draft, setDraft] = useState(note ?? "");
	const save = (text: string | null) => {
		if (wb.commit([{ k: "set", tab: tab.id, r, c, p: { note: text } }], t(text ? "Save note" : "Delete note"))) onClose();
	};
	return (
		<form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (draft.trim() && wb.editable) save(draft.trim()); }}>
			<Field htmlFor="sheets-cell-note" label={t("Note for {cell}", { cell: a1(r, c) })}>
				<Textarea id="sheets-cell-note" value={draft} maxLength={2000} readOnly={!wb.editable} onChange={(event) => setDraft(event.target.value)} />
			</Field>
			{wb.editable && <div className="flex justify-end gap-2">
				{note && <Button type="button" variant="outline" onClick={() => save(null)}>{t("Delete note")}</Button>}
				<Button type="submit" disabled={!draft.trim() || draft.trim() === note}>{t("Save note")}</Button>
			</div>}
		</form>
	);
}

function NameForm({ action, selection: { wb }, onClose, onVersionNamed, pending: submitting }: SheetMenuDialogProps & { pending: RefObject<boolean> }) {
	const t = useT();
	const [text, setText] = useState(action === "copy" ? t("Copy of {name}", { name: wb.meta.title }).slice(0, 160) : action === "new" ? t("Untitled sheet") : "");
	const [revision] = useState(wb.revision);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	return (
		<form className="space-y-3" onSubmit={async (event) => {
			event.preventDefault();
			const name = text.trim();
			if (!name || submitting.current) return;
			submitting.current = true;
			setBusy(true);
			setError("");
			try {
				if (action === "version") {
					await nameCurrentVersion(wb, revision, name);
					onClose();
					onVersionNamed();
				} else if (action === "new" || action === "copy") await createMenuWorkbook(wb, action, name);
			} catch (failure) {
				setError(issueText(failure));
				submitting.current = false;
				setBusy(false);
			}
		}}>
			<Field htmlFor="sheets-menu-name" label={action === "version" ? t("Version name") : t("Workbook name")}>
				<Input id="sheets-menu-name" value={text} maxLength={160} onChange={(event) => setText(event.target.value)} />
			</Field>
			{error && <Alert tone="warning" role="alert">{t(error)}</Alert>}
			<Button type="submit" disabled={busy || wb.saving !== "saved" || !text.trim()}>{t(action === "new" ? "Create" : action === "copy" ? "Make a copy" : "Save name")}</Button>
		</form>
	);
}

function RangeForm({ action, selection, onClose }: SheetMenuDialogProps) {
	const t = useT();
	const { wb, tab, rect } = selection;
	const [separator, setSeparator] = useState(",");
	const [first, setFirst] = useState("");
	const [second, setSecond] = useState("muted");
	const [error, setError] = useState("");
	const split = action === "split";
	const colors = [["muted", "Gray"], ["accent", "Blue"], ["success", "Green"], ["warning", "Yellow"], ["danger", "Red"]] as const;
	return (
		<form className="space-y-3" onSubmit={(event) => {
			event.preventDefault();
			if (!wb.editable) return;
			const cells = wb.state!.data.get(tab.id)!;
			try {
				const ops = split
					? splitTextOps(tab, rect, cells, separator, (r, c) => splitDestinationOccupied(selection, r, c))
					: alternatingFillOps(tab.id, rect, cells, first ? first as CellColour : undefined, second as CellColour);
				if (!ops.length) return setError(t("No selected cells contain the chosen separator."));
				if (wb.commit(ops, split ? t("Split text to columns") : t("Alternating colors"))) onClose();
			} catch (failure) {
				setError(t(issueText(failure)));
			}
		}}>
			<DialogDescription>{split ? t("Split text in {range} into empty cells to its right.", { range: rectName(rect) }) : t("Apply alternating row fills to {range}.", { range: rectName(rect) })}</DialogDescription>
			{split ? (
				<Field htmlFor="sheets-split-separator" label={t("Separator")}>
					<Select id="sheets-split-separator" value={separator} onChange={(event) => setSeparator(event.target.value)}>
						<option value=",">{t("Comma")}</option><option value=";">{t("Semicolon")}</option><option value={"\t"}>{t("Tab")}</option><option value=" ">{t("Space")}</option><option value="|">{t("Vertical bar")}</option>
					</Select>
				</Field>
			) : <div className="grid grid-cols-2 gap-3">
				<Field htmlFor="sheets-first-fill" label={t("First row color")}>
					<Select id="sheets-first-fill" value={first} onChange={(event) => setFirst(event.target.value)}>
						<option value="">{t("No fill")}</option>{colors.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
					</Select>
				</Field>
				<Field htmlFor="sheets-second-fill" label={t("Second row color")}>
					<Select id="sheets-second-fill" value={second} onChange={(event) => setSecond(event.target.value)}>
						{colors.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
					</Select>
				</Field>
			</div>}
			{error && <Alert tone="warning" role="alert">{error}</Alert>}
			<Button type="submit" disabled={!wb.editable}>{t("Apply")}</Button>
		</form>
	);
}

function ColumnStatistics({ selection, dataArea }: SheetMenuDialogProps) {
	const t = useT();
	const columns = columnStats(selection, dataArea);
	const formatter = new Intl.NumberFormat(selection.locale, { maximumFractionDigits: 6 });
	const format = (value: number, count: number) => count ? formatter.format(value) : "—";
	return (
		<>
			<DialogDescription>{t("Entered cells in {range}", { range: rectName(dataArea) })}</DialogDescription>
			{columns.length ? <div className="max-h-72 overflow-auto">
				<table className="w-full text-sm tabular-nums">
					<thead><tr className="text-left text-fg-muted">{["Column", "Entries", "Errors", "Sum", "Average", "Min", "Max"].map((label) => <th key={label} scope="col" className="px-2 py-1">{t(label)}</th>)}</tr></thead>
					<tbody>{columns.map(([column, item]) => (
						<tr key={column} className="border-t border-line">
							<th scope="row" className="px-2 py-1 text-left">{colName(column)}</th>
							{[item.entries, item.errors, format(item.sum, item.numbers), format(item.sum / item.numbers, item.numbers), format(item.min, item.numbers), format(item.max, item.numbers)].map((value, index) => <td key={index} className="px-2 py-1">{value}</td>)}
						</tr>
					))}</tbody>
				</table>
			</div> : <p className="text-sm text-fg-muted">{t("This range is empty.")}</p>}
		</>
	);
}

function FunctionReference() {
	const t = useT();
	const [query, setQuery] = useState("");
	const matches = FUNCTION_NAMES.filter((name) => name.includes(query.trim().toUpperCase()));
	return (
		<>
			<Input aria-label={t("Search functions")} placeholder={t("Search functions")} value={query} onChange={(event) => setQuery(event.target.value)} />
			{matches.length ? <ul className="grid max-h-72 grid-cols-2 gap-2 overflow-auto text-sm sm:grid-cols-3">{matches.map((name) => <li key={name}><code>{name}</code></li>)}</ul> : <p className="text-sm text-fg-muted">{t("No matches.")}</p>}
		</>
	);
}

function Shortcuts() {
	const t = useT();
	return <dl className="max-h-80 divide-y divide-line overflow-auto text-sm">{SHEET_SHORTCUTS.map(([keys, task]) => (
		<div key={keys} className="flex items-center justify-between gap-3 py-2"><dt>{t(task)}</dt><dd><kbd className="whitespace-nowrap rounded-md bg-surface-muted px-2 py-1 text-xs text-fg-muted">{keys}</kbd></dd></div>
	))}</dl>;
}

function Help() {
	const t = useT();
	return <dl className="space-y-3 text-sm">
		<div><dt className="font-medium">{t("Navigate with the keyboard")}</dt><dd className="text-fg-muted">{t("Use the arrow keys to move, Shift with an arrow to select a range, or the name box to jump to a cell such as D12.")}</dd></div>
		<div><dt className="font-medium">{t("Enter a formula")}</dt><dd className="text-fg-muted">{t("Start with an equals sign, such as =SUM(A1:A5). Find supported functions in Help → Function list.")}</dd></div>
		<div><dt className="font-medium">{t("Review changes")}</dt><dd className="text-fg-muted">{t("File → Version history shows saved changes. The assistant opens suggestions for your review.")}</dd></div>
	</dl>;
}
