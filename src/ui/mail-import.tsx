"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Select, Skeleton } from "@mailflare/plugin-sdk/ui";
import { cellId } from "../engine/address";
import { typeOp } from "../model/edit";
import type { Cell, Op } from "../model/types";
import { issueText, sheetsApi, useT } from "./api";

type Fields = { supplier: string; number: string; currency: string; unitPrice: number | null; shipping: number | null; lines: Partial<Record<"number" | "unitPrice" | "shipping" | "currency", number>> };
type Item = { id: string; subject: string; from: string; href: string; fields: Fields };
type Row = { id: string; supplier: string; number: string; unitPrice: string; shipping: string; currency: string; lines: Fields["lines"] };
type Loaded = { revision: number; snapshot: { doc: { tabs: { id: string; name: string }[] }; tabs: Record<string, [number, number, Cell][]> } };

const FIRST_ROW = 3;
const LAST_ROW = 11;

/** Reads quote details out of messages, shows what was found, and writes confirmed rows into a Quotes workbook. */
export function MailImport({ ids, books, onDone, onClose }: { ids: string[]; books: { id: string; title: string }[]; onDone: (id: string) => void; onClose: () => void }) {
	const t = useT();
	const [rows, setRows] = useState<Row[] | null>(null);
	const [target, setTarget] = useState("new");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		sheetsApi<{ items: Item[] }>("/mail/preview", "POST", { ids })
			.then((result) => setRows(result.items.map((item) => ({ id: item.id, supplier: item.fields.supplier, number: item.fields.number, unitPrice: item.fields.unitPrice === null ? "" : String(item.fields.unitPrice), shipping: item.fields.shipping === null ? "" : String(item.fields.shipping), currency: item.fields.currency, lines: item.fields.lines }))))
			.catch((failure) => { setError(issueText(failure)); setRows([]); });
	}, [ids]);

	const edit = (index: number, patch: Partial<Row>) => setRows((current) => current && current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

	const save = async () => {
		if (!rows?.length) return;
		setBusy(true);
		setError("");
		try {
			const id = target === "new" ? (await sheetsApi<{ id: string }>("", "POST", { template: "quotes", title: t("Compare quotes") })).id : target;
			const loaded = await sheetsApi<Loaded>("/" + encodeURIComponent(id));
			const tab = loaded.snapshot.doc.tabs.find((item) => item.name === "Quotes") ?? loaded.snapshot.doc.tabs[0];
			const cells = new Map<number, Cell>((loaded.snapshot.tabs[tab.id] ?? []).map(([r, c, cell]) => [cellId(r, c), cell]));
			let row = FIRST_ROW;
			while (row <= LAST_ROW && cells.has(cellId(row, 0))) row += 1;
			const ops: Op[] = [];
			for (const item of rows) {
				if (row > LAST_ROW) throw new Error(t("The Quotes table is full."));
				const values = [item.supplier, item.number, item.unitPrice, item.shipping, item.currency];
				values.forEach((text, c) => {
					if (text === "") return;
					const op = typeOp(tab.id, row, c, text, cells.get(cellId(row, c))) as Extract<Op, { k: "set" }>;
					const field = (["", "number", "unitPrice", "shipping", "currency"] as const)[c] || undefined;
					const line = field ? item.lines[field] : undefined;
					if (field && line !== undefined) op.p = { ...op.p, src: { m: item.id, l: line, f: field } };
					ops.push(op);
				});
				row += 1;
			}
			if (ops.length) await sheetsApi("/" + encodeURIComponent(id), "PATCH", { id: crypto.randomUUID().replace(/-/g, "").slice(0, 20), base: loaded.revision, label: "Add quotes from mail", ops });
			onDone(id);
		} catch (failure) {
			setError(issueText(failure));
			setBusy(false);
		}
	};

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-w-3xl">
				<DialogHeader>
					<DialogTitle>{t("Add quotes from mail")}</DialogTitle>
					<DialogDescription>{t("Check what was found. Nothing is saved until you confirm.")}</DialogDescription>
				</DialogHeader>
				{error && <Alert tone="danger" role="alert">{error}</Alert>}
				{rows === null ? <Skeleton className="h-24 w-full" /> : (
					<div className="flex flex-col gap-4">
						<ul className="flex flex-col gap-3">
							{rows.map((row, index) => (
								<li key={row.id} className="grid grid-cols-2 gap-2 rounded-xl border border-line p-3 md:grid-cols-5">
									<Input aria-label={t("Supplier")} placeholder={t("Supplier")} value={row.supplier} onChange={(event) => edit(index, { supplier: event.target.value })} />
									<Input aria-label={t("Quote #")} placeholder={t("Quote #")} value={row.number} onChange={(event) => edit(index, { number: event.target.value })} />
									<Input aria-label={t("Unit price")} placeholder={t("Unit price")} inputMode="decimal" value={row.unitPrice} onChange={(event) => edit(index, { unitPrice: event.target.value })} />
									<Input aria-label={t("Shipping")} placeholder={t("Shipping")} inputMode="decimal" value={row.shipping} onChange={(event) => edit(index, { shipping: event.target.value })} />
									<Input aria-label={t("Currency")} placeholder={t("Currency")} maxLength={3} value={row.currency} onChange={(event) => edit(index, { currency: event.target.value.toUpperCase() })} />
								</li>
							))}
						</ul>
						<label className="flex items-center gap-2 text-sm text-fg-muted">
							{t("Save to")}
							<Select value={target} onChange={(event) => setTarget(event.target.value)}>
								<option value="new">{t("A new sheet")}</option>
								{books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
							</Select>
						</label>
					</div>
				)}
				<div className="flex justify-end gap-2">
					<Button variant="outline" onClick={onClose}>{t("Cancel")}</Button>
					<Button disabled={busy || !rows?.length} onClick={() => void save()}>{t("Save to sheet")}</Button>
				</div>
			</DialogContent>
		</Dialog>
	);
}
