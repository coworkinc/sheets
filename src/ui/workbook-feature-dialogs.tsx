"use client";

import { useState } from "react";
import { Alert, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, Input, Textarea } from "@mailflare/plugin-sdk/ui";
import { FileCode, Image, Plus, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import { colIndex, colName, MAX_COLS, MAX_ROWS } from "../engine/address";
import { newId } from "../model/state";
import { imageSource, namedFunctionIssue, qualifyNamedFormula } from "../model/workbook-features";
import type { NamedFunction } from "../model/workbook-features-types";
import { issueText, useT } from "./api";
import { SheetPicture } from "./grid-workbook-features";
import { prepareSheetImage } from "./image-utils";
import type { FeatureDialogProps, ImageDialogProps } from "./workbook-feature-dialog-types";

export function ImageDialog({ request, wb, tab, onClose }: ImageDialogProps) {
	const t = useT();
	const { at, existing, placement } = request;
	const initial = existing ?? (placement === "cell" ? wb.cell(tab.id, at.r, at.c)?.image : undefined);
	const [src, setSrc] = useState(initial?.src ?? "");
	const [alt, setAlt] = useState(initial?.alt ?? "");
	const [column, setColumn] = useState(colName(at.c));
	const [row, setRow] = useState(String(at.r + 1));
	const [width, setWidth] = useState(String(existing?.width ?? 240));
	const [height, setHeight] = useState(String(existing?.height ?? 160));
	const [error, setError] = useState("");
	const [loading, setLoading] = useState(false);
	const normalized = imageSource(src);
	const floating = placement === "floating";
	const save = () => {
		if (!wb.editable || !normalized || loading) return;
		const image = { src: normalized, alt: alt.trim() };
		if (!floating) {
			const cell = wb.cell(tab.id, at.r, at.c);
			if (wb.commit([{ k: "set", tab: tab.id, r: at.r, c: at.c, p: { i: null, image, link: null, src: null }, prev: cell?.i ?? null }], t("Insert image in cell"))) onClose();
			return;
		}
		const c = /^[a-z]{1,3}$/i.test(column) ? colIndex(column) : -1;
		const r = Number(row) - 1;
		const w = Number(width);
		const h = Number(height);
		if (!Number.isInteger(r) || r < 0 || r >= MAX_ROWS || c < 0 || c >= MAX_COLS || !Number.isInteger(w) || w < 40 || w > 1200 || !Number.isInteger(h) || h < 30 || h > 900) return setError(t("Enter a valid anchor cell and image dimensions."));
		const id = existing?.id ?? newId("img");
		if (wb.commit([{ k: "floatingImage", tab: tab.id, id, image: { ...image, at: { r, c }, id, width: w, height: h } }], t(existing ? "Edit image" : "Insert image over cells"))) onClose();
	};
	return (
		<Dialog open onOpenChange={(open) => { if (!open && !loading) onClose(); }}>
			<DialogContent>
				<DialogHeader><DialogTitle>{t(initial ? "Edit image" : floating ? "Insert image over cells" : "Insert image in cell")}</DialogTitle>
					<DialogDescription>{t("Upload an image or enter an HTTPS image URL.")}</DialogDescription></DialogHeader>
				<form className="space-y-3" onSubmit={(event) => { event.preventDefault(); save(); }}>
					<Field htmlFor="sheets-image-file" label={t("Image file")}>
						<Input id="sheets-image-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" disabled={loading} onChange={async (event) => {
							const file = event.target.files?.[0];
							event.target.value = "";
							if (!file) return;
							setLoading(true);
							setError("");
							try { setSrc(await prepareSheetImage(file)); }
							catch (failure) { setError(t(issueText(failure))); }
							finally { setLoading(false); }
						}} />
					</Field>
					<Field htmlFor="sheets-image-url" label={t("Image URL")}>
						<Input id="sheets-image-url" value={src.startsWith("data:") ? "" : src} disabled={loading} onChange={(event) => setSrc(event.target.value)} />
					</Field>
					<Field htmlFor="sheets-image-alt" label={t("Alternative text")}>
						<Input id="sheets-image-alt" maxLength={200} value={alt} onChange={(event) => setAlt(event.target.value)} />
					</Field>
					{normalized && <SheetPicture image={{ src: normalized, alt }} className="max-h-32 max-w-full rounded-md object-contain" />}
					{src.trim() && !normalized && <Alert tone="warning" role="status">{t("Enter a valid HTTPS image URL or choose an image file.")}</Alert>}
					{floating && <div className="grid grid-cols-2 gap-3">
						<Field htmlFor="sheets-image-col" label={t("Anchor column")}><Input id="sheets-image-col" value={column} onChange={(event) => setColumn(event.target.value)} /></Field>
						<Field htmlFor="sheets-image-row" label={t("Anchor row")}><Input id="sheets-image-row" type="number" min={1} max={MAX_ROWS} value={row} onChange={(event) => setRow(event.target.value)} /></Field>
						<Field htmlFor="sheets-image-width" label={t("Width in pixels")}><Input id="sheets-image-width" type="number" min={40} max={1200} value={width} onChange={(event) => setWidth(event.target.value)} /></Field>
						<Field htmlFor="sheets-image-height" label={t("Height in pixels")}><Input id="sheets-image-height" type="number" min={30} max={900} value={height} onChange={(event) => setHeight(event.target.value)} /></Field>
					</div>}
					{error && <Alert tone="warning" role="alert">{error}</Alert>}
					<div className="flex justify-end gap-2">
						{initial && !floating && <Button type="button" variant="outline" onClick={() => {
							if (wb.commit([{ k: "set", tab: tab.id, ...at, p: { image: null } }], t("Remove image"))) onClose();
						}}><Trash2 className="size-4" />{t("Remove")}</Button>}
						<Button type="submit" disabled={!wb.editable || !normalized || loading}><Image className="size-4" />{t(initial ? "Save image" : "Insert image")}</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function NamedFunctionsDialog({ wb, tab, onClose }: FeatureDialogProps) {
	const t = useT();
	const definitions = wb.state!.doc.namedFunctions ?? {};
	const [editing, setEditing] = useState<string | null>(null);
	const [name, setName] = useState("");
	const [args, setArgs] = useState("");
	const [formula, setFormula] = useState("");
	const [description, setDescription] = useState("");
	const [error, setError] = useState("");
	const load = (key: string, definition?: NamedFunction) => {
		setEditing(key);
		setName(key);
		setArgs(definition?.args.join(", ") ?? "");
		setFormula(definition?.formula ?? "");
		setDescription(definition?.description ?? "");
		setError("");
	};
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader><DialogTitle>{t("Named functions")}</DialogTitle><DialogDescription>{t("Reuse formulas across this workbook. Call a named function with the arguments shown in its signature.")}</DialogDescription></DialogHeader>
				<div className="max-h-44 space-y-1 overflow-auto">
					{Object.entries(definitions).sort(([a], [b]) => a.localeCompare(b)).map(([key, definition]) => (
						<Button key={key} type="button" variant="ghost" className="w-full justify-start" onClick={() => load(key, definition)}><FileCode className="size-4" /><code>{key}({definition.args.join(", ")})</code></Button>
					))}
				</div>
				{wb.editable && editing === null && <Button type="button" variant="outline" onClick={() => load("")}><Plus className="size-4" />{t("New function")}</Button>}
				{editing !== null && <form className="space-y-3" onSubmit={(event) => {
					event.preventDefault();
					if (!wb.editable) return;
					const key = name.trim().toUpperCase();
					if (!editing && Object.hasOwn(definitions, key)) return setError(t("A function already uses this name."));
					const definition = { args: args.trim() ? args.split(",").map((arg) => arg.trim().toUpperCase()) : [], formula: qualifyNamedFormula(formula.trim(), tab.name), description: description.trim() || undefined };
					const issue = namedFunctionIssue(key, definition);
					if (issue) return setError(t(issue));
					if (wb.commit([{ k: "namedFunction", name: key, definition }], t("Save named function"))) setEditing(null);
				}}>
					<Field label={t("Function name")} htmlFor="sheets-named-function"><Input id="sheets-named-function" value={name} maxLength={50} readOnly={!!editing || !wb.editable} onChange={(event) => setName(event.target.value)} /></Field>
					<Field label={t("Parameters, separated by commas")} htmlFor="sheets-named-args"><Input id="sheets-named-args" value={args} maxLength={1020} readOnly={!wb.editable} onChange={(event) => setArgs(event.target.value)} /></Field>
					<Field label={t("Formula")} htmlFor="sheets-named-formula"><Textarea id="sheets-named-formula" value={formula} maxLength={4000} readOnly={!wb.editable} onChange={(event) => setFormula(event.target.value)} /></Field>
					<Field label={t("Description")} htmlFor="sheets-named-description"><Input id="sheets-named-description" value={description} maxLength={300} readOnly={!wb.editable} onChange={(event) => setDescription(event.target.value)} /></Field>
					{error && <Alert tone="warning" role="alert">{error}</Alert>}
					<div className="flex justify-end gap-2">
						<Button type="button" variant="ghost" onClick={() => setEditing(null)}>{t("Close")}</Button>
						{wb.editable && editing && <Button type="button" variant="outline" onClick={() => {
							if (window.confirm(t("Delete {name}? Formulas that use it will show an error.", { name: editing })) && wb.commit([{ k: "namedFunction", name: editing, definition: null }], t("Delete named function"))) setEditing(null);
						}}><Trash2 className="size-4" />{t("Delete")}</Button>}
						{wb.editable && <Button type="submit" disabled={!name.trim() || !formula.trim()}><FileCode className="size-4" />{t("Save function")}</Button>}
					</div>
				</form>}
			</DialogContent>
		</Dialog>
	);
}
