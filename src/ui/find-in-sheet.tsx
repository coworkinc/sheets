"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn, Input, Panel, ToolbarButton, ToolbarDivider, zLayer } from "@mailflare/plugin-sdk/ui";
import { ChevronDown, ChevronUp, MoreVerticalOutline, X } from "@mailflare/plugin-sdk/host/components/icons";
import { useT } from "./api";
import type { Pos } from "./grid-utils";
import type { FindInSheetProps } from "./sheet-find-types";
import { TOOLBAR_BUTTON } from "./toolbar-utils";
import { useSheetFindMatches } from "./use-sheet-find-matches";

export function FindInSheet({ wb, tabId, query, setQuery, goTo, onClose, onReplace, rows, ready, inputRef }: FindInSheetProps) {
	const t = useT();
	const matches = useSheetFindMatches({ wb, tabId, query, rows, enabled: ready });
	const [current, setCurrent] = useState<Pos | null>(null);
	const previousSearch = useRef<Pick<FindInSheetProps, "tabId" | "query"> | null>(null);
	const currentIndex = current ? matches.findIndex(({ r, c }) => r === current.r && c === current.c) : -1;
	const count = matches.length;

	useEffect(() => {
		if (!matches.length) {
			previousSearch.current = null;
			return;
		}
		if (previousSearch.current?.tabId === tabId && previousSearch.current.query === query) return;
		previousSearch.current = { tabId, query };
		setCurrent(matches[0]);
		goTo(matches[0].r, matches[0].c);
	}, [goTo, matches, query, tabId]);

	const move = (direction: -1 | 1) => {
		if (!count) return;
		const start = currentIndex < 0 && direction < 0 ? 0 : currentIndex;
		const next = matches[(start + direction + count) % count];
		setCurrent(next);
		goTo(next.r, next.c);
	};
	const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Escape") {
			event.preventDefault();
			onClose();
		} else if (event.target === inputRef.current && event.key === "Enter") {
			event.preventDefault();
			move(event.shiftKey ? -1 : 1);
		}
	};
	const status = !query || !ready ? "" : !count ? t("No matches") : currentIndex >= 0 ? t("{n} of {total}", { n: currentIndex + 1, total: count }) : t("{n} matches", { n: count });

	return (
		<div className={cn("pointer-events-none absolute inset-x-2 top-2 flex justify-end", zLayer.menu)}>
			<Panel role="search" aria-label={t("Find in sheet")} onKeyDown={handleKey} padding="none" className="pointer-events-auto flex w-full max-w-sm items-center gap-1 rounded-lg border border-line p-2 shadow-md">
				<Input ref={inputRef} aria-label={t("Find in sheet")} placeholder={t("Find in sheet")} value={query} onChange={(event) => setQuery(event.target.value)} className="h-8 min-w-0 flex-1" />
				<span role="status" className="shrink-0 whitespace-nowrap text-xs tabular-nums text-fg-muted">{status}</span>
				<ToolbarButton label={t("Find previous")} icon={<ChevronUp size={16} />} className={TOOLBAR_BUTTON} disabled={!count} onClick={() => move(-1)} />
				<ToolbarButton label={t("Find next")} icon={<ChevronDown size={16} />} className={TOOLBAR_BUTTON} disabled={!count} onClick={() => move(1)} />
				<ToolbarDivider className="mx-1 shrink-0" />
				<ToolbarButton label={t("Find and replace")} icon={<MoreVerticalOutline size={16} />} className={TOOLBAR_BUTTON} onClick={onReplace} />
				<ToolbarButton label={t("Close search")} icon={<X size={16} />} className={TOOLBAR_BUTTON} onClick={onClose} />
			</Panel>
		</div>
	);
}
