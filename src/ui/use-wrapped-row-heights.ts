"use client";

import { useEffect, useRef, useState } from "react";
import type { WrappedCell, WrappedRowsOptions } from "./grid-rows-types";
import { collectWrappedCells, measureWrappedCells, retainPendingRowHeights, wrappedRowHeights } from "./grid-rows-utils";

const BATCH_SIZE = 250;
const CACHE_LIMIT = 4096;

export function useWrappedRowHeights({ host, tabId, cells, calc, version, locale, currency, columns, rows, mergeAt, validation, sheetStyle, pending: sheetPending }: WrappedRowsOptions) {
	const cache = useRef(new Map<string, number>());
	const [fonts, setFonts] = useState(0);
	const [layout, setLayout] = useState<{ tabId: string; heights: Map<number, number> }>();

	useEffect(() => {
		const fontSet = host.current?.ownerDocument.fonts;
		if (!fontSet) return;
		const refresh = () => {
			cache.current.clear();
			setFonts((value) => value + 1);
		};
		fontSet.addEventListener("loadingdone", refresh);
		return () => fontSet.removeEventListener("loadingdone", refresh);
	}, [host]);

	useEffect(() => {
		const element = host.current;
		if (sheetPending || !element) return;
		const samples = collectWrappedCells({ tabId, cells, calc, version, locale, currency, columns, rows, mergeAt, validation, sheetStyle });
		if (!samples.length) {
			setLayout(undefined);
			return;
		}
		const heights = new Map<string, number>();
		const missing = new Map<string, WrappedCell>();
		for (const sample of samples) {
			const cached = cache.current.get(sample.key);
			if (cached !== undefined) heights.set(sample.key, cached);
			else if (!missing.has(sample.key)) missing.set(sample.key, sample);
		}
		const pending = [...missing.values()];
		if (pending.length > BATCH_SIZE) {
			const scrollRow = Number(element.parentElement?.dataset.firstVisibleRow ?? 0);
			pending.sort((a, b) => Math.abs(a.firstRow - scrollRow) - Math.abs(b.firstRow - scrollRow));
		}
		const publish = (finished: boolean) => {
			const measured = wrappedRowHeights(samples, heights);
			const partial = finished ? null : new Map(heights);
			setLayout((current) => {
				const next = new Map(measured);
				if (partial && current?.tabId === tabId) retainPendingRowHeights(next, current.heights, samples, partial);
				if (current?.tabId === tabId && current.heights.size === next.size && [...next].every(([row, height]) => current.heights.get(row) === height)) return current;
				return { tabId, heights: next };
			});
		};
		let start = 0;
		let frame = 0;
		const measure = () => {
			const batch = pending.slice(start, start + BATCH_SIZE);
			const values = measureWrappedCells(element, batch);
			for (const [index, sample] of batch.entries()) {
				const height = values[index];
				heights.set(sample.key, height);
				cache.current.set(sample.key, height);
			}
			const measuredFirstBatch = start === 0;
			start += batch.length;
			if (measuredFirstBatch || start === pending.length) publish(start === pending.length);
			if (start < pending.length) frame = requestAnimationFrame(measure);
		};
		measure();
		return () => {
			cancelAnimationFrame(frame);
			for (const key of cache.current.keys()) {
				if (cache.current.size <= CACHE_LIMIT) break;
				cache.current.delete(key);
			}
		};
	}, [host, tabId, cells, calc, version, locale, currency, columns, rows, mergeAt, validation, sheetStyle, fonts, sheetPending]);

	return layout?.tabId === tabId && layout.heights.size ? layout.heights : undefined;
}
