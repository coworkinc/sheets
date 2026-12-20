"use client";

import { useEffect, useMemo, useState } from "react";
import {
	Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger,
	EmptyState, IconButton, SkeletonRows, Table,
} from "@mailflare/plugin-sdk/ui";
import { ChevronDown, Clock, MoreVertical, Star, Table as TableIcon, Trash2, UserRound, Users } from "@mailflare/plugin-sdk/host/components/icons";
import { useCurrentUser } from "@mailflare/plugin-sdk/host/hooks/use-current-user";
import { getUserTimeZone } from "@mailflare/plugin-sdk/host/lib/time/utils";
import { useLocale, useT } from "./api";
import { WorkbookActions } from "./recent-actions";
import { WorkbookName } from "./recent-name";
import { createWorkbookDateFormatter } from "./recent-dates";
import type { RecentWorkbooksProps, WorkbookOpenHistory, WorkbookView } from "./recent-types";
import { filterWorkbooks, openWorkbookRow, OWNER_VIEWS, readWorkbookOpens, WORKBOOK_VIEWS } from "./recent-utils";

export function RecentWorkbooks({ books, search, onChange, onError }: RecentWorkbooksProps) {
	const t = useT();
	const locale = useLocale();
	const userId = useCurrentUser()?.id;
	const [view, setView] = useState<WorkbookView>("recent");
	const [history, setHistory] = useState<WorkbookOpenHistory | null>(null);
	const [now, setNow] = useState(Date.now);
	const title = t(WORKBOOK_VIEWS.find((item) => item.id === view)?.label ?? "Recent");
	const ownerFilter = OWNER_VIEWS.find((item) => item.id === view);
	const visible = useMemo(() => filterWorkbooks(books ?? [], view, search), [books, view, search]);
	const timeZone = getUserTimeZone();
	const formatDate = useMemo(() => createWorkbookDateFormatter(locale, timeZone, now), [locale, timeZone, now]);
	const openDates = history && history.userId === userId ? history.opened : null;

	useEffect(() => {
		const refresh = () => setNow(Date.now());
		const timer = window.setInterval(refresh, 15_000);
		window.addEventListener("pageshow", refresh);
		return () => {
			window.clearInterval(timer);
			window.removeEventListener("pageshow", refresh);
		};
	}, []);

	useEffect(() => {
		if (!userId || !books) return;
		const refresh = () => {
			setHistory({ userId, opened: readWorkbookOpens(userId, books) });
			setNow(Date.now());
		};
		refresh();
		window.addEventListener("storage", refresh);
		window.addEventListener("pageshow", refresh);
		return () => {
			window.removeEventListener("storage", refresh);
			window.removeEventListener("pageshow", refresh);
		};
	}, [books, userId]);

	return (
		<>
			{books === null ? <SkeletonRows /> : (
				<Table stickyHeader aria-label={title} className="border-spacing-y-0 text-fg [&_td]:rounded-none! [&_td]:border-b [&_td]:border-line-subtle [&_td]:py-2 [&_th]:border-b [&_th]:border-line [&_th]:text-sm [&_th]:normal-case! [&_tbody_tr:hover>td]:bg-success-tint">
					<thead>
						<tr>
							<th scope="col" className="w-1/2">{title}</th>
							<th scope="col">
								<DropdownMenu>
									<DropdownMenuTrigger asChild>
										<Button
											variant="ghost"
											size="icon"
											data-active={Boolean(ownerFilter)}
											aria-label={ownerFilter ? t("Owner filter, {filter}", { filter: t(ownerFilter.label) }) : t("Filter by owner")}
											className="gap-1 border-0 p-0 text-sm hover:bg-transparent hover:text-fg data-[active=true]:text-accent-strong"
										>
											{t("Owner")}<ChevronDown className="size-4" aria-hidden />
										</Button>
									</DropdownMenuTrigger>
									<DropdownMenuContent align="start">
										{OWNER_VIEWS.map((item) => (
											<DropdownMenuCheckboxItem key={item.id} icon={item.id === "owned" ? <UserRound className="size-4" /> : <Users className="size-4" />} checked={view === item.id} onCheckedChange={(checked) => setView(checked ? item.id : "recent")}>
												{t(item.label)}
											</DropdownMenuCheckboxItem>
										))}
									</DropdownMenuContent>
								</DropdownMenu>
							</th>
							<th scope="col">{t("Created")}</th>
							<th scope="col" className="whitespace-nowrap">{t("Last Open")}</th>
							<th scope="col" className="text-right">
								<DropdownMenu>
									<DropdownMenuTrigger asChild>
										<IconButton aria-label={t("Sheet views")}><MoreVertical className="size-5" weight="bold" aria-hidden /></IconButton>
									</DropdownMenuTrigger>
									<DropdownMenuContent>
										{WORKBOOK_VIEWS.map((item) => (
											<DropdownMenuCheckboxItem key={item.id} icon={item.id === "starred" ? <Star className="size-4" /> : item.id === "trash" ? <Trash2 className="size-4" /> : <Clock className="size-4" />} checked={view === item.id} onCheckedChange={() => setView(item.id)}>
												{t(item.label)}
											</DropdownMenuCheckboxItem>
										))}
									</DropdownMenuContent>
								</DropdownMenu>
							</th>
						</tr>
					</thead>
					<tbody>
						{visible.length === 0 && (
							<tr>
								<EmptyState asChild>
									<td colSpan={5}>{search ? t("No sheets match your search.") : view === "trash" ? t("The trash is empty") : t("No sheets here yet. Start with a blank sheet, a template, a file, or a message from your inbox.")}</td>
								</EmptyState>
							</tr>
						)}
						{visible.map((book) => {
							const openedAt = openDates?.get(book.id);
							return (
								<tr
									key={book.id}
									className={book.trashed ? undefined : "cursor-pointer"}
									onClick={book.trashed ? undefined : (event) => openWorkbookRow(event, book.id)}
								>
									<td>
										<div className="flex items-center gap-3">
											<TableIcon className="size-5 shrink-0 text-success-accent" aria-hidden />
											{book.trashed ? (
												<span className="max-w-48 truncate font-medium sm:max-w-xs" title={book.title}>{book.title}</span>
											) : (
												<WorkbookName book={book} onChange={onChange} onError={onError} />
											)}
											{book.shared && <Users className="size-4 shrink-0 text-fg-muted" aria-label={t("Shared")} />}
										</div>
									</td>
									<td><div className="max-w-40 truncate" title={book.ownerName ?? undefined}>{book.role === "owner" ? t("me") : book.ownerName || "—"}</div></td>
									<td className="whitespace-nowrap">{formatDate(book.createdAt)}</td>
									<td className="whitespace-nowrap">{formatDate(openedAt)}</td>
									<td className="text-right"><WorkbookActions book={book} onChange={onChange} onError={onError} /></td>
								</tr>
							);
						})}
					</tbody>
				</Table>
			)}
		</>
	);
}
