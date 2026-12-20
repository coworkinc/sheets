"use client";

import { useMemo, useState } from "react";
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, Input, Select } from "@mailflare/plugin-sdk/ui";
import { colName, parseRect, rectName, type Rect } from "../engine/address";
import { newId } from "../model/state";
import type { Op, TabMeta, Tone } from "../model/types";
import { useT } from "./api";
import { TONES } from "./grid-utils";
import type { WorkbookApi } from "./use-workbook";

type Common = { open: boolean; onClose: () => void };

export function FindDialog({ open, onClose, wb, tab, goTo }: Common & { wb: WorkbookApi; tab: TabMeta; goTo: (r: number, c: number) => void }) {
	const t = useT();
	const [find, setFind] = useState("");
	const [replace, setReplace] = useState("");
	const [matchCase, setMatchCase] = useState(false);
	const [formulas, setFormulas] = useState(false);
	const [message, setMessage] = useState("");

	const matches = useMemo(() => {
		if (!open || !find || !wb.state) return [] as { r: number; c: number }[];
		const needle = matchCase ? find : find.toLowerCase();
		const out: { r: number; c: number }[] = [];
		for (const [id, cell] of wb.state.data.get(tab.id) ?? []) {
			const text = formulas || !cell.i?.startsWith("=") ? cell.i ?? "" : String(wb.engine!.calc.get(tab.id, Math.floor(id / 200), id % 200) ?? "");
			if ((matchCase ? text : text.toLowerCase()).includes(needle)) out.push({ r: Math.floor(id / 200), c: id % 200 });
		}
		return out.sort((a, b) => a.r - b.r || a.c - b.c);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, find, matchCase, formulas, tab.id, wb.version]);
	const [index, setIndex] = useState(0);

	const next = () => {
		if (!matches.length) return setMessage(t("No matches"));
		const at = index % matches.length;
		goTo(matches[at].r, matches[at].c);
		setIndex(at + 1);
		setMessage(t("{n} of {total}", { n: at + 1, total: matches.length }));
	};
	const replaceAll = () => {
		const ops: Op[] = matches.flatMap(({ r, c }) => {
			const cell = wb.cell(tab.id, r, c);
			if (cell?.i === undefined || (!formulas && cell.i.startsWith("="))) return [];
			const pattern = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "g" : "gi");
			return [{ k: "set", tab: tab.id, r, c, p: { i: cell.i.replace(pattern, () => replace) }, prev: cell.i } as Op];
		});
		wb.commit(ops, "Replace all");
		setMessage(t("Replaced in {n} cells", { n: ops.length }));
	};

	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader><DialogTitle>{t("Find and replace")}</DialogTitle><DialogDescription>{t("Searches the current tab.")}</DialogDescription></DialogHeader>
				<div className="space-y-3">
					<Field htmlFor="" label={t("Find")}><Input value={find} autoFocus onChange={(event) => { setFind(event.target.value); setIndex(0); }} onKeyDown={(event) => event.key === "Enter" && next()} /></Field>
					<Field htmlFor="" label={t("Replace with")}><Input value={replace} onChange={(event) => setReplace(event.target.value)} /></Field>
					<label className="flex items-center gap-2 text-sm"><Checkbox checked={matchCase} onChange={(event) => setMatchCase(event.target.checked)} />{t("Match case")}</label>
					<label className="flex items-center gap-2 text-sm"><Checkbox checked={formulas} onChange={(event) => setFormulas(event.target.checked)} />{t("Also search inside formulas")}</label>
					<p className="min-h-5 text-sm text-fg-muted" role="status">{message}</p>
					<div className="flex justify-end gap-2">
						<Button variant="outline" onClick={next} disabled={!find}>{t("Find next")}</Button>
						<Button onClick={replaceAll} disabled={!find || !wb.editable}>{t("Replace all")}</Button>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}

export function ValidationDialog({ open, onClose, wb, tab, rect }: Common & { wb: WorkbookApi; tab: TabMeta; rect: Rect }) {
	const t = useT();
	const [kind, setKind] = useState<"list" | "check" | "none">("list");
	const [items, setItems] = useState("");
	const save = () => {
		const others = (tab.valid ?? []).filter((item) => item.rect.r1 > rect.r2 || item.rect.r2 < rect.r1 || item.rect.c1 > rect.c2 || item.rect.c2 < rect.c1);
		const added = kind === "none" ? [] : [{ id: newId("v"), rect, kind, ...(kind === "list" ? { items: items.split(/[,\n]/).map((item) => item.trim()).filter(Boolean).slice(0, 100) } : {}) }];
		wb.commit([{ k: "tabMeta", id: tab.id, patch: { valid: [...others, ...added] as never } }], "Data validation");
		onClose();
	};
	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader><DialogTitle>{t("Dropdowns and checkboxes")}</DialogTitle><DialogDescription>{t("Applies to {range}.", { range: rectName(rect) })}</DialogDescription></DialogHeader>
				<div className="space-y-3">
					<Field htmlFor="" label={t("Type")}>
						<Select density="compact" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
							<option value="list">{t("Dropdown list")}</option><option value="check">{t("Checkbox")}</option><option value="none">{t("Remove")}</option>
						</Select>
					</Field>
					{kind === "list" && <Field htmlFor="" label={t("Choices, separated by commas")}><Input value={items} onChange={(event) => setItems(event.target.value)} placeholder="New, Won, Lost" /></Field>}
					<div className="flex justify-end"><Button onClick={save} disabled={kind === "list" && !items.trim()}>{t("Apply")}</Button></div>
				</div>
			</DialogContent>
		</Dialog>
	);
}

export function ConditionDialog({ open, onClose, wb, tab, rect }: Common & { wb: WorkbookApi; tab: TabMeta; rect: Rect }) {
	const t = useT();
	const [rule, setRule] = useState<"gt" | "lt" | "eq" | "ne" | "contains" | "empty">("gt");
	const [value, setValue] = useState("");
	const [tone, setTone] = useState<Tone>("warning");
	const rules = tab.cond ?? [];
	const commit = (cond: typeof rules) => wb.commit([{ k: "tabMeta", id: tab.id, patch: { cond } }], "Conditional formatting");
	return (
		<Dialog open={open} onOpenChange={(next) => !next && onClose()}>
			<DialogContent className="sm:max-w-[460px]">
				<DialogHeader><DialogTitle>{t("Conditional formatting")}</DialogTitle><DialogDescription>{t("Colours cells that match, without changing them.")}</DialogDescription></DialogHeader>
				<div className="space-y-3">
					<p className="text-sm text-fg-muted">{t("Range")}: {rectName(rect)}</p>
					<div className="grid grid-cols-2 gap-3">
						<Field htmlFor="" label={t("When the cell")}>
							<Select density="compact" value={rule} onChange={(event) => setRule(event.target.value as typeof rule)}>
								<option value="gt">{t("is greater than")}</option><option value="lt">{t("is less than")}</option><option value="eq">{t("is equal to")}</option><option value="ne">{t("is not equal to")}</option><option value="contains">{t("contains")}</option><option value="empty">{t("is empty")}</option>
							</Select>
						</Field>
						<Field htmlFor="" label={t("Colour")}>
							<Select density="compact" value={tone} onChange={(event) => setTone(event.target.value as Tone)}>{TONES.map((item) => <option key={item} value={item}>{t(item)}</option>)}</Select>
						</Field>
					</div>
					{rule !== "empty" && <Field htmlFor="" label={t("Value")}><Input value={value} onChange={(event) => setValue(event.target.value)} /></Field>}
					<div className="flex justify-end"><Button disabled={!wb.editable || (rule !== "empty" && !value)} onClick={() => { commit([...rules, { id: newId("k"), rect, rule, a: value, bg: tone }]); setValue(""); }}>{t("Add rule")}</Button></div>
					{rules.length > 0 && (
						<ul className="divide-y divide-line rounded-lg border border-line text-sm">
							{rules.map((item) => (
								<li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2">
									<span>{rectName(item.rect)} · {t(item.rule)} {item.a} · {t(item.bg ?? "muted")}</span>
									<Button size="sm" variant="ghost" onClick={() => commit(rules.filter((rule2) => rule2.id !== item.id))}>{t("Remove")}</Button>
								</li>
							))}
						</ul>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}

export function NamesDialog({ open, onClose, wb, tab, rect }: Common & { wb: WorkbookApi; tab: TabMeta; rect: Rect }) {
	const t = useT();
	const [name, setName] = useState("");
	const names = wb.state?.doc.names ?? {};
	const valid = /^[A-Za-z_][A-Za-z0-9_]{0,49}$/.test(name) && !parseRect(name);
	const quoted = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(tab.name) ? tab.name : "'" + tab.name.replace(/'/g, "''") + "'";
	const abs = (r: number, c: number) => "$" + colName(c) + "$" + (r + 1);
	const text = quoted + "!" + abs(rect.r1, rect.c1) + (rect.r1 === rect.r2 && rect.c1 === rect.c2 ? "" : ":" + abs(rect.r2, rect.c2));
	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[460px]">
				<DialogHeader><DialogTitle>{t("Named ranges")}</DialogTitle><DialogDescription>{t("Use a name in formulas instead of a range, such as =SUM(Prices).")}</DialogDescription></DialogHeader>
				<div className="space-y-3">
					<div className="flex items-end gap-2">
						<div className="flex-1"><Field htmlFor="" label={t("Name for {range}", { range: rectName(rect) })}><Input value={name} onChange={(event) => setName(event.target.value)} /></Field></div>
						<Button disabled={!valid || !wb.editable} onClick={() => { wb.commit([{ k: "names", names: { ...names, [name]: text } }], "Name a range"); setName(""); }}>{t("Add")}</Button>
					</div>
					{Object.keys(names).length === 0 ? <p className="text-sm text-fg-muted">{t("No named ranges yet.")}</p> : (
						<ul className="divide-y divide-line rounded-lg border border-line text-sm">
							{Object.entries(names).map(([key, value]) => (
								<li key={key} className="flex items-center justify-between px-3 py-2"><span><strong>{key}</strong> <span className="text-fg-muted">{value}</span></span><Button size="sm" variant="ghost" onClick={() => { const { [key]: _drop, ...rest } = names; wb.commit([{ k: "names", names: rest }], "Remove named range"); }}>{t("Remove")}</Button></li>
							))}
						</ul>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}

export type FilterSpec = { col: number; hidden: string[] };

export function FilterDialog({ open, onClose, wb, tab, col, spec, setSpec }: Common & { wb: WorkbookApi; tab: TabMeta; col: number; spec: FilterSpec | null; setSpec: (spec: FilterSpec | null) => void }) {
	const t = useT();
	const [hidden, setHidden] = useState<string[]>(spec?.col === col ? spec.hidden : []);
	const values = useMemo(() => {
		if (!open || !wb.state) return [] as string[];
		const found = new Set<string>();
		for (const id of wb.state.data.get(tab.id)?.keys() ?? []) {
			if (id % 200 !== col || Math.floor(id / 200) === 0) continue;
			found.add(String(wb.engine!.calc.get(tab.id, Math.floor(id / 200), col) ?? ""));
		}
		return [...found].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 300);
	}, [open, col, tab.id, wb]);
	return (
		<Dialog open={open} onOpenChange={(value) => !value && onClose()}>
			<DialogContent className="sm:max-w-[400px]">
				<DialogHeader><DialogTitle>{t("Filter column {col}", { col: colName(col) })}</DialogTitle><DialogDescription>{t("Only you see this filter. Row 1 is treated as the header.")}</DialogDescription></DialogHeader>
				<div className="max-h-72 space-y-1 overflow-auto">
					{values.length === 0 && <Alert tone="warning">{t("This column has no values below the header.")}</Alert>}
					{values.map((value) => (
						<label key={value} className="flex items-center gap-2 text-sm"><Checkbox checked={!hidden.includes(value)} onChange={(event) => setHidden((list) => (event.target.checked ? list.filter((item) => item !== value) : [...list, value]))} />{value === "" ? t("(blank)") : value}</label>
					))}
				</div>
				<div className="flex justify-between">
					<Button variant="outline" onClick={() => { setSpec(null); onClose(); }}>{t("Clear filter")}</Button>
					<Button onClick={() => { setSpec(hidden.length ? { col, hidden } : null); onClose(); }}>{t("Apply")}</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}

