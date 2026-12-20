import { CELL_COLOURS, CELL_FILL, CELL_INK } from "./colour-swatches-utils";
import type { CanvasTheme } from "./grid-canvas-types";

export function readCanvasTheme(canvas: HTMLCanvasElement): CanvasTheme {
	const probe = canvas.ownerDocument.createElement("span");
	canvas.parentElement!.append(probe);
	const read = (className: string, property: "color" | "backgroundColor" | "fontFamily" | "fontWeight") => {
		probe.className = className;
		return getComputedStyle(probe)[property];
	};
	try {
		probe.className = "sheet-measure";
		const metrics = getComputedStyle(probe);
		const fontSize = parseFloat(metrics.fontSize);
		const lineHeight = parseFloat(metrics.lineHeight);
		const paddingX = parseFloat(metrics.paddingLeft);
		const paddingY = parseFloat(metrics.paddingTop);
		return {
			fill: Object.fromEntries(CELL_COLOURS.map((tone) => [tone, read(CELL_FILL[tone], "backgroundColor")])) as CanvasTheme["fill"],
			ink: Object.fromEntries(CELL_COLOURS.map((tone) => [tone, read(CELL_INK[tone], "color")])) as CanvasTheme["ink"],
			surface: read("bg-surface", "backgroundColor"),
			line: read("text-line-strong", "color"),
			muted: read("text-fg-muted", "color"),
			accent: read("text-accent", "color"),
			link: read("text-accent-strong", "color"),
			warning: read("text-warning", "color"),
			text: read("", "color"),
			emphasis: read("font-semibold", "color"),
			foreground: read("text-fg", "color"),
			font: read("", "fontFamily"),
			serif: read("font-serif", "fontFamily"),
			mono: read("font-mono", "fontFamily"),
			weight: read("", "fontWeight"),
			heavy: read("font-semibold", "fontWeight"),
			fontSize, lineHeight, paddingX, paddingY,
		};
	} finally {
		probe.remove();
	}
}
