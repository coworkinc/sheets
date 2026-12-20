"use client";
/* eslint-disable react-hooks/set-state-in-effect -- these effects load data or reset a form when a dialog opens */
import { useEffect, useState, type KeyboardEvent } from "react";
import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, Textarea, ToolbarButton, zLayer } from "@mailflare/plugin-sdk/ui";
import { ChevronDown, Mail, Settings, Sigma, Sparkles, Tag } from "@mailflare/plugin-sdk/host/components/icons";
import { a1, parseRect, rectName } from "../engine/address";
import { FUNCTION_NAMES } from "../engine/functions";
import { useT } from "./api";
import type { FormulaBarProps } from "./formula-bar-types";
import { rectOfSel } from "./grid-utils";

export function FormulaBar({ sel, draft, editing, readOnly, hasSource, setDraft, beginBar, finish, jumpTo, namedRanges, manageNamedRanges, showSource, display, summarize }: FormulaBarProps) {
	const t = useT();
	const name = rectName(rectOfSel(sel));
	const [box, setBox] = useState(name);
	useEffect(() => setBox(name), [name]);
	const word = /([A-Za-z]+)$/.exec(draft.startsWith("=") ? draft : "")?.[1]?.toUpperCase();
	const hints = word && word.length >= 1 && !/\($/.test(draft) ? FUNCTION_NAMES.filter((fn) => fn.startsWith(word) && fn !== word).slice(0, 6) : [];

	const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Enter" && !event.altKey) {
			event.preventDefault();
			finish(true, true);
		} else if (event.key === "Escape") {
			event.preventDefault();
			finish(false, false);
		} else if (event.key === "Tab" && hints.length) {
			event.preventDefault();
			setDraft(draft.slice(0, draft.length - (word?.length ?? 0)) + hints[0] + "(");
		}
	};

	return (
		<div className="relative flex h-7 min-w-0 shrink-0 items-center gap-1 border-y border-line bg-surface pr-2">
			<form
				onSubmit={(event) => {
					event.preventDefault();
					const rect = parseRect(box);
					if (rect) {
						setBox(rectName(rect));
						jumpTo({ a: { r: rect.r1, c: rect.c1 }, f: { r: rect.r2, c: rect.c2 } });
						return;
					}
					const typedName = box.trim().toLowerCase();
					const range = namedRanges.find((item) => item.name.toLowerCase() === typedName);
					setBox(range ? rectName(rectOfSel(range.selection)) : name);
					if (range) jumpTo(range.selection, range.tabId);
				}}
				className="flex h-full w-28 shrink-0 items-center border-r border-line pr-1 max-sm:w-20"
			>
				<Input aria-label={t("Cell or range")} className="h-full min-w-0 flex-1 rounded-none border-transparent px-2 py-0 text-xs tabular-nums shadow-none focus-visible:border-b-focus" value={box} onChange={(event) => setBox(event.target.value)} />
				{(namedRanges.length > 0 || manageNamedRanges) && (
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<ToolbarButton label={t("Named ranges")} icon={<ChevronDown className="size-3" />} className="size-5 rounded-sm data-[state=open]:bg-accent-tint" />
						</DropdownMenuTrigger>
						<DropdownMenuContent density="compact" align="start">
							{namedRanges.map((range) => (
									<DropdownMenuItem key={range.name} icon={<Tag className="size-4" />} onSelect={() => {
										setBox(rectName(rectOfSel(range.selection)));
										jumpTo(range.selection, range.tabId);
									}}><span className="flex items-center justify-between gap-3"><span>{range.name}</span><span className="text-xs text-fg-muted">{rectName(rectOfSel(range.selection))}</span></span></DropdownMenuItem>
							))}
							{manageNamedRanges && namedRanges.length > 0 && <DropdownMenuSeparator />}
							{manageNamedRanges && <DropdownMenuItem icon={<Settings className="size-4" />} onSelect={manageNamedRanges}>{t("Manage named ranges")}</DropdownMenuItem>}
						</DropdownMenuContent>
					</DropdownMenu>
				)}
			</form>
			<span aria-hidden className="w-6 shrink-0 text-center font-serif text-sm italic text-fg-muted">ƒx</span>
			<Textarea
				data-formula
				rows={1}
				aria-label={t("Value or formula for {cell}", { cell: a1(sel.a.r, sel.a.c) })}
				className="block h-full min-h-0 min-w-0 flex-1 resize-none whitespace-pre rounded-none border-transparent px-1 pb-0 pt-0.5 text-sm leading-5 shadow-none focus-visible:border-transparent focus-visible:border-b-focus focus-visible:ring-0"
				value={editing ? draft : display}
				readOnly={readOnly}
				autoComplete="off"
				onFocus={() => !readOnly && beginBar()}
				onChange={(event) => setDraft(event.target.value)}
				onKeyDown={onKey}
				onBlur={() => finish(true, false)}
			/>
			{hasSource && <Button size="sm" variant="ghost" className="h-5 shrink-0 gap-1 rounded-md px-2 text-fg-body hover:bg-surface-muted" onClick={showSource}><Mail className="size-3" /><span className="max-sm:sr-only">{t("Source")}</span></Button>}
			{hints.length > 0 && (
				<ul role="listbox" className={cn(zLayer.menu, "absolute left-36 top-full min-w-40 rounded-lg border border-line bg-surface p-1 text-sm shadow-lg max-sm:left-28")}>
					{hints.map((hint) => <li key={hint} role="option" aria-selected={false} className="flex items-center gap-2 rounded-md px-2 py-1 font-mono text-fg-body"><Sigma className="size-4 shrink-0" aria-hidden />{hint}</li>)}
					<li className="px-2 py-1 text-xs text-fg-muted">{t("Press Tab to complete")}</li>
				</ul>
			)}
		</div>
	);
}
