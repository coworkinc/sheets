"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@mailflare/plugin-sdk/ui";
import { issueText, sheetsApi, useT } from "./api";
import type { WorkbookActionsProps } from "./recent-types";
import { workbookHref } from "./recent-utils";

/** The workbook name: a click opens it, a double click renames it in place. */
export function WorkbookName({ book, onChange, onError }: WorkbookActionsProps) {
	const t = useT();
	const [editing, setEditing] = useState(false);
	const [title, setTitle] = useState(book.title);
	const [busy, setBusy] = useState(false);
	const openTimer = useRef<number | null>(null);
	const finished = useRef(false);
	const canRename = book.role === "owner" || book.role === "editor";

	useEffect(() => () => { if (openTimer.current) window.clearTimeout(openTimer.current); }, []);

	function cancelOpen() {
		if (openTimer.current) window.clearTimeout(openTimer.current);
		openTimer.current = null;
	}

	async function save() {
		if (finished.current) return;
		finished.current = true;
		const next = title.trim();
		if (!next || next === book.title) {
			setEditing(false);
			return;
		}
		setBusy(true);
		onError("");
		try {
			await sheetsApi("/" + encodeURIComponent(book.id) + "/settings", "PATCH", { title: next });
			await onChange();
		} catch (error) {
			onError(issueText(error));
		} finally {
			setBusy(false);
			setEditing(false);
		}
	}

	if (editing) {
		return (
			<Input
				autoFocus
				className="h-8 max-w-48 text-sm font-medium sm:max-w-xs"
				aria-label={t("Name")}
				value={title}
				maxLength={160}
				readOnly={busy}
				onFocus={(event) => event.target.select()}
				onChange={(event) => setTitle(event.target.value)}
				onBlur={() => void save()}
				onKeyDown={(event) => {
					if (event.key === "Enter") void save();
					if (event.key === "Escape") { finished.current = true; setEditing(false); }
				}}
			/>
		);
	}

	return (
		<a
			className="max-w-48 truncate font-medium hover:no-underline sm:max-w-xs"
			title={book.title}
			href={workbookHref(book.id)}
			onClick={(event) => {
				// Keep new-tab clicks native; otherwise wait a moment so a double click can rename instead of open.
				if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !canRename) return;
				event.preventDefault();
				if (event.detail > 1) return;
				cancelOpen();
				const href = workbookHref(book.id);
				openTimer.current = window.setTimeout(() => { window.location.href = href; }, 250);
			}}
			onDoubleClick={(event) => {
				if (!canRename) return;
				event.preventDefault();
				cancelOpen();
				finished.current = false;
				setTitle(book.title);
				setEditing(true);
			}}
		>
			{book.title}
		</a>
	);
}
