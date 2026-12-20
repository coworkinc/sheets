"use client";

import { Button, cn, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger, ToolbarButton } from "@mailflare/plugin-sdk/ui";
import { ChevronDown } from "@mailflare/plugin-sdk/host/components/icons";
import type { SheetToolbarAction, ToolbarCommand, ToolbarOption, ToolbarPickerProps, ToolbarPickerSubmenuProps } from "./toolbar-types";
import { TOOLBAR_BUTTON } from "./toolbar-utils";

export function ToolbarActionButtons({ actions }: { actions: SheetToolbarAction[] }) {
	return actions.map(({ id, label, icon, disabled, pressed, onSelect }) => (
		<ToolbarButton key={id} label={label} icon={icon} disabled={disabled} aria-pressed={pressed} onClick={onSelect} className={TOOLBAR_BUTTON} />
	));
}

export function ToolbarActionItems({ actions }: { actions: SheetToolbarAction[] }) {
	return actions.map(({ id, label, icon, disabled, pressed, onSelect }) => pressed === undefined ? (
		<DropdownMenuItem key={id} icon={icon} disabled={disabled} onSelect={onSelect}>{label}</DropdownMenuItem>
	) : (
		<DropdownMenuCheckboxItem key={id} icon={icon} checked={pressed} disabled={disabled} onSelect={onSelect}>{label}</DropdownMenuCheckboxItem>
	));
}

export function MenuCommandItems({ commands }: { commands: ToolbarCommand[] }) {
	return commands.map(({ id, label, disabled, onSelect, icon }) => <DropdownMenuItem key={id} icon={icon} disabled={disabled} onSelect={onSelect}>{label}</DropdownMenuItem>);
}

export function ToolbarOptionItems({ options }: { options: ToolbarOption[] }) {
	return options.map(({ id, icon, label, selected, onSelect, detail, className }) => (
		<DropdownMenuCheckboxItem key={id} icon={icon} checked={selected} onSelect={onSelect}>
			<span className="flex items-center justify-between gap-6">
				<span className={className}>{label}</span>
				{detail && <span className="tabular-nums text-fg-muted">{detail}</span>}
			</span>
		</DropdownMenuCheckboxItem>
	));
}

export function ToolbarPicker({ label, value, options, disabled, showChevron, className, children }: ToolbarPickerProps) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button aria-label={label} type="button" variant="ghost" size="sm" disabled={disabled} className={cn("h-7 justify-between gap-1 rounded-md px-2 text-xs text-fg-body hover:bg-surface-strong data-[state=open]:bg-accent-tint", className)}>
					{value}{showChevron && <ChevronDown aria-hidden size={10} weight="fill" className="shrink-0 text-fg-muted" />}
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent density="compact" align="start" itemLayout="check" highlight="neutral"><ToolbarOptionItems options={options} />{children}</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function ToolbarPickerSubmenu({ label, options, disabled, value, children, icon }: ToolbarPickerSubmenuProps) {
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger icon={icon} disabled={disabled}>
				<span className="flex items-center justify-between gap-4"><span>{label}</span><span className="text-xs text-fg-muted">{value}</span></span>
			</DropdownMenuSubTrigger>
			<DropdownMenuSubContent density="compact"><ToolbarOptionItems options={options} />{children}</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}
