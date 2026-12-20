"use client";

import { IconButton } from "@mailflare/plugin-sdk/ui";
import { Minus, Pencil, Plus, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import type { CSSProperties } from "react";
import type { AxisGroup, FloatingImage, SheetImage } from "../model/workbook-features-types";
import { imageSource } from "../model/workbook-features";

export function SheetPicture({ image, className }: { image: SheetImage; className: string }) {
	const src = imageSource(image.src);
	return src ? <img src={src} alt={image.alt} loading="lazy" draggable={false} referrerPolicy="no-referrer" className={className} /> : null;
}

export function GridFloatingImage({ image, style, editable, edit, remove }: { image: FloatingImage; style: CSSProperties; editable: boolean; edit: () => void; remove: () => void }) {
	return (
		<div data-nopick className="group absolute overflow-hidden rounded-md border border-line bg-surface shadow-sm" style={style} onKeyDown={(event) => event.stopPropagation()}>
			<SheetPicture image={image} className="size-full object-contain" />
			{editable && <div className="absolute right-0 top-0 flex gap-1 rounded-md bg-surface p-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
				<IconButton aria-label="Edit image" onClick={edit}><Pencil className="size-4" /></IconButton>
				<IconButton aria-label="Remove image" onClick={remove}><Trash2 className="size-4" /></IconButton>
			</div>}
		</div>
	);
}

export function GridGroupButton({ group, label, style, onToggle }: { group: AxisGroup; label: string; style: CSSProperties; onToggle: () => void }) {
	return <IconButton data-nopick aria-label={label} aria-expanded={!group.collapsed} onClick={onToggle} style={style} className="absolute size-5 rounded-md border border-line bg-surface p-0" onKeyDown={(event) => event.stopPropagation()}>
		{group.collapsed ? <Plus className="size-3" /> : <Minus className="size-3" />}
	</IconButton>;
}
