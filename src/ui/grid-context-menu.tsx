"use client";

import { createPortal } from "react-dom";
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@mailflare/plugin-sdk/ui";
import { ClipboardText, MoreVerticalOutline, Plus, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import { useT } from "./api";
import { FormattingSubmenu } from "./formatting-menus";
import type { GridContextMenuProps } from "./grid-context-menu-types";
import { gridContextCommands } from "./grid-context-menu-utils";
import { MenuCommandItems } from "./toolbar-controls";

export function GridContextMenu({ target, commands, close, focusGrid }: GridContextMenuProps) {
	const t = useT();
	const items = target ? gridContextCommands(target.kind, commands) : null;
	return (
		<DropdownMenu open={!!target} onOpenChange={(open) => { if (!open) close(); }} modal={false}>
			{target && createPortal(
				<DropdownMenuTrigger asChild key={`${target.clientX}:${target.clientY}`}>
					<span aria-hidden className="pointer-events-none fixed size-0" style={{ left: target.clientX, top: target.clientY }} />
				</DropdownMenuTrigger>,
				document.body,
			)}
			<DropdownMenuContent density="compact" side="right" align="start" sideOffset={0} sticky="always"
				className="max-h-[min(80vh,var(--radix-dropdown-menu-content-available-height,80vh))]" aria-label={t("Sheet actions")} aria-labelledby={undefined}
				onCloseAutoFocus={(event) => event.preventDefault()}
				onKeyDownCapture={(event) => { if (event.key === "Escape") focusGrid(); }}>
				{items && <>
					<MenuCommandItems commands={items.clipboard} />
					<FormattingSubmenu label={t("Paste special")} icon={<ClipboardText className="size-4" />} disabled={items.pasteSpecial.every((item) => item.disabled)}>
						<MenuCommandItems commands={items.pasteSpecial} />
					</FormattingSubmenu>
					<DropdownMenuSeparator />
					<MenuCommandItems commands={items.structure} />
					{items.insertCells.length > 0 && <FormattingSubmenu label={t("Insert cells")} icon={<Plus className="size-4" />} disabled={items.insertCells.every((item) => item.disabled)}>
						<MenuCommandItems commands={items.insertCells} />
					</FormattingSubmenu>}
					{items.deleteCells.length > 0 && <FormattingSubmenu label={t("Delete cells")} icon={<Trash2 className="size-4" />} disabled={items.deleteCells.every((item) => item.disabled)}>
						<MenuCommandItems commands={items.deleteCells} />
					</FormattingSubmenu>}
					<MenuCommandItems commands={items.clear} />
					{items.cellActions.length > 0 && <>
						<DropdownMenuSeparator />
						<MenuCommandItems commands={items.cellActions} />
					</>}
					{items.more.length > 0 && <FormattingSubmenu label={t("More actions")} icon={<MoreVerticalOutline className="size-4" />} disabled={items.more.every((item) => item.disabled)}>
						<MenuCommandItems commands={items.more} />
					</FormattingSubmenu>}
				</>}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
