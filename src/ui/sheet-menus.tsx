"use client";

import { createContext, useContext, useId, useRef, useState } from "react";
import type { PointerEvent } from "react";
import type { SheetMenusProps, SheetMenusState } from "./toolbar-types";

const SheetMenusContext = createContext<SheetMenusState | null>(null);

export function SheetMenus({ label, children }: SheetMenusProps) {
	const [openMenu, setOpenMenu] = useState<string | null>(null);
	const activeMenu = useRef<string | null>(null);

	function activateMenu(menu: string | null) {
		activeMenu.current = menu;
		setOpenMenu(menu);
	}

	return (
		<SheetMenusContext.Provider value={{ openMenu, activeMenu, activateMenu }}>
			<nav aria-label={label} className="mb-1.5 flex items-center overflow-x-auto px-2">{children}</nav>
		</SheetMenusContext.Provider>
	);
}

export function useSheetMenu(onCloseAutoFocus?: (event: Event) => void) {
	const id = useId();
	const { openMenu, activeMenu, activateMenu } = useContext(SheetMenusContext)!;

	return {
		open: openMenu === id,
		onOpenChange(open: boolean) {
			if (open) activateMenu(id);
			else if (activeMenu.current === id) activateMenu(null);
		},
		onPointerEnter(event: PointerEvent<HTMLButtonElement>) {
			if (event.pointerType === "mouse" && activeMenu.current && activeMenu.current !== id) activateMenu(id);
		},
		onCloseAutoFocus(event: Event) {
			onCloseAutoFocus?.(event);
			// The previous menu must not take focus back from its neighbor.
			if (activeMenu.current && activeMenu.current !== id) event.preventDefault();
		},
	};
}
