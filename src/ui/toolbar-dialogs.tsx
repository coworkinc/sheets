"use client";

import { useRef, useState } from "react";
import { Alert, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, Input } from "@mailflare/plugin-sdk/ui";
import { colName } from "../engine/address";
import type { Cell } from "../model/types";
import { sheetLink } from "../model/links";
import { useT } from "./api";
import type { FilterSpec } from "./dialogs";
import type { SavedFilterView, ToolbarCommand } from "./toolbar-types";
import { readFilterViews } from "./toolbar-utils";

export function ToolbarSearchDialog({ title, placeholder, commands, onClose }: { title: string; placeholder: string; commands: ToolbarCommand[]; onClose: () => void }) {
	const t = useT();
	const [query, setQuery] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const invoking = useRef(false);
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const matches = commands.filter((command) => terms.every((term) => command.label.toLowerCase().includes(term)));
	const select = (command: ToolbarCommand) => {
		invoking.current = true;
		onClose();
		if (command.requiresGesture) command.onSelect();
		else requestAnimationFrame(command.onSelect);
	};

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent onCloseAutoFocus={(event) => { if (invoking.current) event.preventDefault(); }}>
				<DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
				<Input ref={input} aria-label={placeholder} placeholder={placeholder} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
					if (event.key === "ArrowDown") {
						event.preventDefault();
						list.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
					}
					if (event.key === "Enter") {
						const first = matches.find((command) => !command.disabled);
						if (first) select(first);
					}
				}} />
				<div ref={list} className="max-h-64 space-y-0.5 overflow-auto" onKeyDown={(event) => {
					if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
					const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
					const next = buttons.findIndex((button) => button === event.target) + (event.key === "ArrowDown" ? 1 : -1);
					if (next >= buttons.length) return;
					event.preventDefault();
					if (next < 0) input.current?.focus();
					else buttons[next].focus();
				}}>
					{matches.map((command) => <Button key={command.id} type="button" variant="ghost" size="sm" className="w-full justify-start" disabled={command.disabled} onClick={() => select(command)}><span aria-hidden className="flex size-4 shrink-0 items-center justify-center">{command.icon}</span>{command.label}</Button>)}
					{matches.length === 0 && <p className="p-2 text-sm text-fg-muted">{t("No matches.")}</p>}
				</div>
			</DialogContent>
		</Dialog>
	);
}

export function ToolbarNumberDialog({ title, label, value, min, max, onClose, onSave }: { title: string; label: string; value: number; min: number; max: number; onClose: () => void; onSave: (value: number) => void }) {
	const t = useT();
	const [text, setText] = useState(String(value));
	const number = Number(text);
	const valid = text.trim() !== "" && Number.isInteger(number) && number >= min && number <= max;
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
				<form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (valid) onSave(number); }}>
					<Field htmlFor="sheet-toolbar-number" label={label}><Input id="sheet-toolbar-number" type="number" min={min} max={max} value={text} onChange={(event) => setText(event.target.value)} /></Field>
					<Button type="submit" disabled={!valid}>{t("Apply")}</Button>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function CellLinkDialog({ cell, onClose, onSave }: { cell: Cell | undefined; onClose: () => void; onSave: (link: string | null, label?: string) => void }) {
	const t = useT();
	const [href, setHref] = useState(cell?.link ?? "");
	const [error, setError] = useState(false);
	const formula = cell?.i?.startsWith("=");
	const [label, setLabel] = useState(formula ? "" : cell?.i ?? "");
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader><DialogTitle>{cell?.link ? t("Edit link") : t("Insert link")}</DialogTitle></DialogHeader>
				<form className="space-y-3" onSubmit={(event) => {
					event.preventDefault();
					const link = sheetLink(href);
					if (!link) return setError(true);
					onSave(link, formula || label === cell?.i ? undefined : label || link);
				}}>
					<Field htmlFor="sheet-link-url" label={t("Link address")}><Input id="sheet-link-url" value={href} maxLength={2048} placeholder="https://" onChange={(event) => { setHref(event.target.value); setError(false); }} /></Field>
					{!formula && <Field htmlFor="sheet-link-label" label={t("Display text")}><Input id="sheet-link-label" value={label} maxLength={10000} onChange={(event) => setLabel(event.target.value)} /></Field>}
					{error && <Alert tone="warning" role="alert">{t("Enter an HTTP, HTTPS, or mailto address.")}</Alert>}
					<div className="flex justify-between gap-2">
						{cell?.link && <Button variant="outline" type="button" onClick={() => onSave(null)}>{t("Remove link")}</Button>}
						<Button className="ml-auto" type="submit" disabled={!href.trim()}>{t("Apply")}</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function FilterViewsDialog({ storageKey, current, onClose, onApply, onConfigure }: { storageKey: string; current: FilterSpec | null; onClose: () => void; onApply: (spec: FilterSpec | null) => void; onConfigure: () => void }) {
	const t = useT();
	const [views, setViews] = useState<SavedFilterView[]>(() => readFilterViews(storageKey));
	const [name, setName] = useState("");
	const [storageError, setStorageError] = useState(false);
	const nameUsed = views.some((view) => view.name.toLowerCase() === name.trim().toLowerCase());
	const save = (next: SavedFilterView[]) => {
		try {
			localStorage.setItem(storageKey, JSON.stringify(next));
			setViews(next);
			setStorageError(false);
		} catch {
			setStorageError(true);
		}
	};
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader><DialogTitle>{t("Filter views")}</DialogTitle><DialogDescription>{t("Saved filters for this sheet are kept in this browser.")}</DialogDescription></DialogHeader>
				{views.length > 0 && <ul className="max-h-64 space-y-1 overflow-auto">
					{views.map((view) => (
						<li key={view.name} className="flex items-center justify-between gap-2">
							<Button variant="ghost" size="sm" className="min-w-0 justify-start" onClick={() => onApply(view.spec)}><span className="truncate">{view.name}</span><span className="text-fg-muted">{colName(view.spec.col)}</span></Button>
							<Button variant="ghost" size="sm" aria-label={t("Remove filter view {name}", { name: view.name })} onClick={() => save(views.filter((item) => item !== view))}>{t("Remove")}</Button>
						</li>
					))}
				</ul>}
				{storageError && <Alert tone="warning" role="alert">{t("This browser could not save the filter views.")}</Alert>}
				{current ? (
					<form className="flex items-end gap-2" onSubmit={(event) => {
						event.preventDefault();
						if (!name.trim() || nameUsed) return;
						save([...views, { name: name.trim(), spec: current }]);
						setName("");
					}}>
						<Field label={t("Save current filter as")} htmlFor="sheet-filter-name"><Input id="sheet-filter-name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></Field>
						<Button type="submit" disabled={!name.trim() || nameUsed}>{t("Save")}</Button>
					</form>
				) : <Button variant="outline" onClick={onConfigure}>{t("Set a column filter")}</Button>}
				{current && <Button variant="outline" onClick={() => onApply(null)}>{t("Clear active filter")}</Button>}
			</DialogContent>
		</Dialog>
	);
}
