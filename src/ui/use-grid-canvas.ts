import { useLayoutEffect, useRef } from "react";
import { paintGridCanvas } from "./grid-canvas-paint-utils";
import { readCanvasTheme } from "./grid-canvas-theme-utils";
import type { CanvasGrid, GridCanvasProps } from "./grid-canvas-types";

export function useGridCanvas(grid: CanvasGrid, props: GridCanvasProps) {
	const ref = useRef<HTMLCanvasElement>(null);
	const frame = useRef({ grid, props });
	const redraw = useRef<() => void>(() => {});

	useLayoutEffect(() => {
		const canvas = ref.current;
		if (!canvas) return;
		const doc = canvas.ownerDocument;
		let theme = readCanvasTheme(canvas);
		const images = new Map<string, HTMLImageElement>();
		const loadImage = (url: string) => {
			let image = images.get(url);
			if (!image) {
				image = doc.createElement("img");
				image.referrerPolicy = "no-referrer";
				image.decoding = "async";
				image.onload = draw;
				image.src = url;
			}
			images.delete(url);
			images.set(url, image);
			return image;
		};
		const draw = () => {
			paintGridCanvas(canvas, theme, frame.current.grid, frame.current.props, loadImage);
			// Keep nearby images around without retaining images from the whole workbook.
			let excess = images.size - Math.max(256, frame.current.grid.cells.length);
			for (const [url, image] of images) {
				if (excess <= 0) break;
				image.onload = null;
				images.delete(url);
				excess -= 1;
			}
		};
		const refreshTheme = () => {
			theme = readCanvasTheme(canvas);
			draw();
		};
		const observer = new MutationObserver(refreshTheme);
		observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
		doc.fonts.addEventListener("loadingdone", refreshTheme);
		let resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
		const resolutionChanged = () => {
			resolution.removeEventListener("change", resolutionChanged);
			resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
			resolution.addEventListener("change", resolutionChanged);
			refreshTheme();
		};
		resolution.addEventListener("change", resolutionChanged);
		const unsubscribe = props.preview.subscribe(draw);
		redraw.current = draw;
		return () => {
			observer.disconnect();
			doc.fonts.removeEventListener("loadingdone", refreshTheme);
			resolution.removeEventListener("change", resolutionChanged);
			unsubscribe();
			for (const image of images.values()) image.onload = null;
			redraw.current = () => {};
		};
	}, [props.preview]);

	useLayoutEffect(() => {
		frame.current = { grid, props };
		redraw.current();
	}, [grid, props]);

	return ref;
}
