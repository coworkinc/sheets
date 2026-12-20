"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import type { RowScrollLayout } from "./grid-rows-types";
import { rowAtOffset } from "./grid-rows-utils";

export function useRowScrollAnchor(box: RefObject<HTMLDivElement | null>, { tabId, rows, offsets, frozenCount }: RowScrollLayout) {
	const previous = useRef<RowScrollLayout | null>(null);
	useLayoutEffect(() => {
		const before = previous.current;
		previous.current = { tabId, rows, offsets, frozenCount };
		const element = box.current;
		if (!element?.scrollTop || !before || before.tabId !== tabId || before.rows !== rows || before.frozenCount !== frozenCount) return;
		const y = element.scrollTop + before.offsets[frozenCount];
		const index = rowAtOffset(before.offsets, y);
		const withinRow = Math.min(y - before.offsets[index], offsets[index + 1] - offsets[index] - 1);
		const top = Math.max(0, offsets[index] + withinRow - offsets[frozenCount]);
		if (Math.abs(top - element.scrollTop) >= 1) element.scrollTop = top;
	}, [box, tabId, rows, offsets, frozenCount]);
}
