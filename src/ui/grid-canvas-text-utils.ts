import type { CanvasTheme, CellDisplay } from "./grid-canvas-types";
import { cellFontSize, rotationTextWidth, wrappedText } from "./grid-rows-utils";

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

function characters(text: string) {
	return graphemes ? Array.from(graphemes.segment(text), ({ segment }) => segment) : Array.from(text);
}

function ellipsis(ctx: CanvasRenderingContext2D, text: string, width: number) {
	if (ctx.measureText(text).width <= width) return text;
	if (ctx.measureText("…").width > width) return "";
	const parts = characters(text);
	let first = 0;
	let last = parts.length;
	while (first < last) {
		const middle = Math.ceil((first + last) / 2);
		if (ctx.measureText(parts.slice(0, middle).join("") + "…").width <= width) first = middle;
		else last = middle - 1;
	}
	return parts.slice(0, first).join("") + "…";
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
	const lines: string[] = [];
	for (const paragraph of wrappedText(text).split("\n")) {
		let line = "";
		for (const word of paragraph.match(/[^\s]+|[\t ]+|\s/gu) ?? []) {
			if (line && word.trim() && ctx.measureText(line + word).width > width) {
				lines.push(line.trimEnd());
				line = "";
			}
			if (ctx.measureText(word).width <= width || !word.trim()) {
				line += word;
				continue;
			}
			for (const character of characters(word)) {
				if (line && ctx.measureText(line + character).width > width) {
					lines.push(line);
					line = "";
				}
				line += character;
			}
		}
		lines.push(line);
	}
	return lines;
}

export function paintCellText(ctx: CanvasRenderingContext2D, theme: CanvasTheme, display: CellDisplay, x: number, y: number, width: number, height: number, merged: boolean) {
	const { style, text, align, ink, link, overflow } = display;
	const rotation = style?.rot;
	const size = cellFontSize(style) ?? theme.fontSize;
	const family = style?.ff === "serif" ? theme.serif : style?.ff === "mono" ? theme.mono : theme.font;
	ctx.font = `${style?.i ? "italic" : "normal"} ${style?.b ? theme.heavy : theme.weight} ${size}px ${family}`;
	ctx.fillStyle = style?.b ? theme.emphasis : ink ? theme.ink[ink] : link ? theme.link : overflow ? theme.foreground : theme.text;
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	const metrics = ctx.measureText("Mg");
	const ascent = metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent;
	const descent = metrics.fontBoundingBoxDescent ?? metrics.actualBoundingBoxDescent;
	const lineHeight = rotation || !display.clip && !overflow ? size * 1.25 : theme.lineHeight;
	const baseline = (lineHeight - ascent - descent) / 2 + ascent;
	const available = Math.max(1, width - theme.paddingX * 2 - (overflow ? 0 : 1));
	const left = x + theme.paddingX;
	const contentHeight = height - theme.paddingY - (overflow ? 0 : 1);

	const draw = (line: string, start: number, top: number, span: number) => {
		const lineWidth = ctx.measureText(line).width;
		const origin = start + (align === "r" ? span - lineWidth : align === "c" ? (span - lineWidth) / 2 : 0);
		ctx.fillText(line, origin, top + baseline);
		if (style?.u || link) ctx.fillRect(origin, top + baseline + (link ? 2 : 1), lineWidth, 1);
		if (style?.s) ctx.fillRect(origin, top + baseline - ascent / 3, lineWidth, 1);
	};

	if (rotation) {
		ctx.translate(x + width / 2, y + height / 2);
		if (rotation === "stack") {
			const columns = wrappedText(text).split("\n").map(characters);
			const rows = Math.max(...columns.map((column) => column.length));
			for (const [column, glyphs] of columns.entries()) for (const [row, glyph] of glyphs.entries()) {
				const glyphWidth = ctx.measureText(glyph).width;
				const offset = ((columns.length - 1) / 2 - column) * lineHeight;
				draw(glyph, offset - glyphWidth / 2, row * size - rows * size / 2, glyphWidth);
			}
		} else {
			ctx.rotate(-rotation * Math.PI / 180);
			const lines = wrap(ctx, text, rotationTextWidth(width, rotation) ?? Infinity);
			const span = Math.max(...lines.map((line) => ctx.measureText(line).width));
			for (const [index, line] of lines.entries()) draw(line, -span / 2, (index - lines.length / 2) * lineHeight, span);
		}
		return;
	}
	const singleLine = text.replace(/[\t\r\n\f ]+/g, " ").replace(/^ | $/g, "");
	const lines = overflow ? [singleLine] : display.clip ? [ellipsis(ctx, singleLine, available)] : wrap(ctx, text, available);
	const remaining = contentHeight - lines.length * lineHeight;
	const shift = merged && display.clip || style?.va === "m" ? remaining / 2 : style?.va === "b" ? remaining : 0;
	for (const [index, line] of lines.entries()) draw(line, left, y + theme.paddingY + shift + index * lineHeight, available);
}
