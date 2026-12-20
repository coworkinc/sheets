import { cellId } from "../engine/address";
import { imageSource } from "../model/workbook-features";
import { borderSegments } from "./grid-borders-utils";
import { paintCellText } from "./grid-canvas-text-utils";
import type { CanvasBox, CanvasCell, CanvasGrid, CanvasTheme, GridCanvasProps } from "./grid-canvas-types";
import { isEdited } from "./grid-canvas-utils";
import { selectionIntersects } from "./grid-selection-utils";

function clip(ctx: CanvasRenderingContext2D, box: CanvasBox) {
	ctx.beginPath();
	ctx.rect(box.left, box.top, box.right - box.left, box.bottom - box.top);
	ctx.clip();
}

function paintBorders(ctx: CanvasRenderingContext2D, theme: CanvasTheme, cell: CanvasCell, props: GridCanvasProps) {
	const { width, height } = cell.box;
	const { offsets, rowY } = props.view;
	for (const { edge, line, position } of borderSegments({ cells: props.data.cells, rect: cell.bounds, offsets, rowOffsets: rowY, rowIndex: cell.index })) {
		const horizontal = edge === "top" || edge === "bottom";
		const length = Number(horizontal ? position.width : position.height);
		const start = Number(horizontal ? position.left : position.top);
		const far = edge === "right" || edge === "bottom";
		const edgeSize = horizontal ? height : width;
		const thickness = line.stroke === "medium" ? 2 : 1;
		const paint = (inset: number) => {
			const across = far ? edgeSize - inset - thickness : inset;
			if (line.stroke === "dashed" || line.stroke === "dotted") {
				const dash = line.stroke === "dashed" ? 3 : 1;
				for (let along = 0; along < length; along += dash * 2) {
					const size = Math.min(dash, length - along);
					if (horizontal) ctx.fillRect(start + along, across, size, thickness);
					else ctx.fillRect(across, start + along, thickness, size);
				}
			} else if (horizontal) ctx.fillRect(start, across, length, thickness);
			else ctx.fillRect(across, start, thickness, length);
		};
		ctx.fillStyle = line.colour ? theme.ink[line.colour] : theme.muted;
		paint(0);
		if (line.stroke === "double") paint(2);
	}
}

function paintMark(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, colour: string) {
	ctx.fillStyle = colour;
	ctx.beginPath();
	ctx.roundRect(x, y, 6, 6, radius);
	ctx.fill();
}

export function paintGridCanvas(canvas: HTMLCanvasElement, theme: CanvasTheme, grid: CanvasGrid, props: GridCanvasProps, loadImage: (url: string) => HTMLImageElement) {
	const ctx = canvas.getContext("2d");
	const { view, editing, commented } = props;
	if (!ctx || !view.width || !view.height) return;
	// Limit backing pixels on high-DPI displays and at larger sheet zooms.
	const ratio = Math.min(window.devicePixelRatio * view.zoom / 100, 8192 / view.width, 8192 / view.height, Math.sqrt(16_000_000 / view.width / view.height));
	const pixelsWide = Math.max(1, Math.round(view.width * ratio));
	const pixelsHigh = Math.max(1, Math.round(view.height * ratio));
	if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
	if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
	ctx.setTransform(pixelsWide / view.width, 0, 0, pixelsHigh / view.height, 0, 0);
	ctx.clearRect(0, 0, view.width, view.height);
	const id = cellId(props.active.r, props.active.c);
	const active = props.mergeAt.get(id)?.rect ?? { r1: props.active.r, c1: props.active.c };
	const area = props.preview.getSnapshot() ?? props.area;

	for (const cell of grid.cells) {
		const { r, c, box, frozen, merge, display } = cell;
		if (isEdited(editing, r, c)) continue;
		const { x, y, width, height } = box;
		ctx.save();
		clip(ctx, box);
		ctx.translate(x, y);
		if (display?.background || frozen || merge) {
			ctx.fillStyle = display?.background ? theme.fill[display.background] : theme.surface;
			ctx.fillRect(0, 0, width, height);
		}
		if (display && (r !== active.r1 || c !== active.c1) && selectionIntersects(area, cell.bounds)) {
			ctx.fillStyle = theme.accent;
			ctx.globalAlpha = 0.12;
			ctx.fillRect(0, 0, width, height);
			ctx.globalAlpha = 1;
		}
		if (view.showGridlines || display?.style?.bd) {
			ctx.fillStyle = display?.style?.bd ? theme.muted : theme.line;
			ctx.fillRect(width - 1, 0, 1, height);
			ctx.fillRect(0, height - 1, width - 1, 1);
		}
		if (display) {
			const picture = display.cell?.image;
			if (picture) {
				const source = imageSource(picture.src);
				const image = source ? loadImage(source) : null;
				if (image?.complete && image.naturalWidth && image.naturalHeight) {
					const contentWidth = Math.max(0, width - 1 - theme.paddingX * 2);
					const contentHeight = Math.max(0, height - 1 - theme.paddingY);
					const scale = Math.min(contentWidth / image.naturalWidth, contentHeight / image.naturalHeight);
					const imageWidth = image.naturalWidth * scale;
					const imageHeight = image.naturalHeight * scale;
					ctx.drawImage(image, theme.paddingX + (contentWidth - imageWidth) / 2, theme.paddingY + (contentHeight - imageHeight) / 2, imageWidth, imageHeight);
				}
			} else if (display.text && !display.check && !display.overflow) {
				ctx.save();
				paintCellText(ctx, theme, display, 0, 0, width, height, merge);
				ctx.restore();
			}
			if (display.style?.edges || merge) paintBorders(ctx, theme, cell, props);
			if (commented.has(cellId(r, c))) paintMark(ctx, width - 9, 2, 3, theme.warning);
			if (display.cell?.src) paintMark(ctx, width - 9, height - 9, 2, theme.accent);
			if (display.cell?.note) paintMark(ctx, 2, 2, 2, theme.muted);
		}
		ctx.restore();
	}
	for (const { box, x, width, display } of grid.overflow) {
		ctx.save();
		clip(ctx, box);
		paintCellText(ctx, theme, display, x, box.y, width, box.height, false);
		ctx.restore();
	}
}
