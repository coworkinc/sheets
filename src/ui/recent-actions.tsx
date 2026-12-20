"use client";

import { useRef, useState } from "react";
import {
	Alert, Button, confirmDestructive, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
	DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
	Field, IconButton, Input,
} from "@mailflare/plugin-sdk/ui";
import { Copy, ExternalLink, MoreVertical, Pencil, RotateCcw, Star, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import { issueText, sheetsApi, useT } from "./api";
import type { WorkbookActionsProps, WorkbookNameAction, WorkbookSettingsPatch } from "./recent-types";
import { workbookHref } from "./recent-utils";

export function WorkbookActions({ book, onChange, onError }: WorkbookActionsProps) {
	const t = useT();
	const [nameAction, setNameAction] = useState<WorkbookNameAction | null>(null);
	const [title, setTitle] = useState(book.title);
	const [nameError, setNameError] = useState("");
	const [busy, setBusy] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const ownsWorkbook = book.role === "owner";
	const canRename = ownsWorkbook || book.role === "editor";
	const apiPath = "/" + encodeURIComponent(book.id);
	const newTitle = title.trim();
	const duplicating = nameAction === "duplicate";
	const canSubmitName = !!newTitle && (duplicating || newTitle !== book.title) && !busy;

	async function update(settings: WorkbookSettingsPatch) {
		setBusy(true);
		if (settings.title !== undefined) setNameError("");
		else onError("");
		try {
			await sheetsApi(apiPath + "/settings", "PATCH", settings);
			await onChange();
			if (settings.title !== undefined) setNameAction(null);
		} catch (error) {
			if (settings.title !== undefined) setNameError(issueText(error));
			else onError(issueText(error));
		} finally {
			setBusy(false);
		}
	}

	async function duplicate(title: string) {
		setBusy(true);
		setNameError("");
		onError("");
		try {
			await sheetsApi(apiPath + "/duplicate", "POST", { title });
			await onChange();
			setNameAction(null);
		} catch (error) {
			setNameError(issueText(error));
		} finally {
			setBusy(false);
		}
	}

	async function deleteForever() {
		if (!await confirmDestructive(t("Delete “{title}” for good? This cannot be undone.", { title: book.title }))) return;
		setBusy(true);
		onError("");
		try {
			await sheetsApi(apiPath, "DELETE");
			await onChange();
		} catch (error) {
			onError(issueText(error));
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger asChild>
					<IconButton ref={trigger} aria-label={t("Actions for {title}", { title: book.title })} disabled={busy}>
						<MoreVertical className="size-5" aria-hidden />
					</IconButton>
				</DropdownMenuTrigger>
				<DropdownMenuContent onCloseAutoFocus={(event) => { if (nameAction) event.preventDefault(); }}>
					{book.trashed ? (
						<>
							<DropdownMenuItem icon={<RotateCcw className="size-4" />} onSelect={() => void update({ trashed: false })}>{t("Restore")}</DropdownMenuItem>
							<DropdownMenuItem icon={<Trash2 className="size-4" />} destructive onSelect={() => void deleteForever()}>{t("Delete for good")}</DropdownMenuItem>
						</>
					) : (
						<>
							<DropdownMenuItem icon={<Pencil className="size-4" />} disabled={!canRename} onSelect={() => { setTitle(book.title); setNameError(""); setNameAction("rename"); }}>{t("Rename")}</DropdownMenuItem>
							<DropdownMenuItem icon={<Copy className="size-4" />} onSelect={() => { setTitle(t("Copy of {name}", { name: book.title }).slice(0, 160)); setNameError(""); setNameAction("duplicate"); }}>{t("Duplicate")}</DropdownMenuItem>
							<DropdownMenuItem icon={<Trash2 className="size-4" />} destructive disabled={!ownsWorkbook} onSelect={() => void update({ trashed: true })}>{t("Remove")}</DropdownMenuItem>
							<DropdownMenuItem asChild>
								<a href={workbookHref(book.id)} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4 shrink-0" aria-hidden />{t("Open in New tab")}</a>
							</DropdownMenuItem>
							{ownsWorkbook && (
								<>
									<DropdownMenuSeparator />
									<DropdownMenuItem icon={<Star className={book.starred ? "size-4 fill-current text-warning" : "size-4"} />} onSelect={() => void update({ starred: !book.starred })}>
										{book.starred ? t("Remove star") : t("Star")}
									</DropdownMenuItem>
								</>
							)}
						</>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			<Dialog open={nameAction !== null} onOpenChange={(open) => { if (!open && !busy) setNameAction(null); }}>
				<DialogContent onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus(); }}>
					<DialogHeader>
						<DialogTitle>{duplicating ? t("Duplicate sheet") : t("Rename sheet")}</DialogTitle>
						<DialogDescription className="sr-only">{duplicating ? t("Enter a name for the copy.") : t("Enter a new name for this sheet.")}</DialogDescription>
					</DialogHeader>
					<form className="space-y-4" onSubmit={(event) => {
						event.preventDefault();
						if (!canSubmitName) return;
						if (duplicating) void duplicate(newTitle);
						else void update({ title: newTitle });
					}}>
						<Field label={t("Name")} htmlFor={`workbook-title-${book.id}`}>
							<Input id={`workbook-title-${book.id}`} value={title} onChange={(event) => setTitle(event.target.value)} onFocus={(event) => event.target.select()} maxLength={160} readOnly={busy} required />
						</Field>
						{nameError && <Alert tone="danger" role="alert">{nameError}</Alert>}
						<div className="flex justify-end gap-2">
							<Button type="button" variant="ghost" disabled={busy} onClick={() => setNameAction(null)}>{t("Cancel")}</Button>
							<Button type="submit" disabled={!canSubmitName}>{duplicating ? t("Duplicate") : t("Save")}</Button>
						</div>
					</form>
				</DialogContent>
			</Dialog>
		</>
	);
}
