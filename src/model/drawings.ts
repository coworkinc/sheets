import type { DrawingKind, DrawingPoint, DrawingShape, SheetDrawing } from "./drawing-types";

export const DRAWING_WIDTH = 640;
export const DRAWING_HEIGHT = 400;
export const DRAWING_LIMIT = 12;
export const DRAWING_SHAPE_LIMIT = 48;
export const DRAWING_POINT_LIMIT = 96;

const bounded = (value: number, low: number, high: number) => Math.min(high, Math.max(low, Math.round(value)));

export function fitDrawingShape(shape: DrawingShape): DrawingShape {
	const w = bounded(shape.w, 1, DRAWING_WIDTH);
	const h = bounded(shape.h, 1, DRAWING_HEIGHT);
	return { ...shape, w, h, x: bounded(shape.x, 0, DRAWING_WIDTH - w), y: bounded(shape.y, 0, DRAWING_HEIGHT - h) };
}

export function createDrawingShape(id: string, kind: DrawingKind, stroke: DrawingPoint[]): DrawingShape {
	const last = stroke[stroke.length - 1];
	const first = stroke[0];
	const line = kind === "line" || kind === "arrow" || kind === "freehand";
	const path = kind === "freehand" ? stroke : [first, last];
	const x = Math.min(...path.map(([x]) => x));
	const y = Math.min(...path.map(([, y]) => y));
	const w = Math.max(1, Math.max(...path.map(([x]) => x)) - x);
	const h = Math.max(1, Math.max(...path.map(([, y]) => y)) - y);
	return fitDrawingShape({
		id, kind, x, y, w: line || w > 3 ? w : 130, h: line || h > 3 ? h : kind === "text" ? 38 : 80,
		ink: "graphite", stroke: 3, ...(kind === "text" && { text: "" }),
		...(line && { points: path.map(([px, py]): DrawingPoint => [Math.round((px - x) / w * 1000), Math.round((py - y) / h * 1000)]) }),
	});
}

export function drawingIssue(drawing: SheetDrawing) {
	if (drawing.shapes.length > DRAWING_SHAPE_LIMIT || JSON.stringify(drawing).length > 24_000) return "This drawing is too large. Remove some shapes or strokes.";
	if (new Set(drawing.shapes.map((shape) => shape.id)).size !== drawing.shapes.length) return "This drawing contains duplicate objects.";
	if (drawing.shapes.some((shape) => shape.x + shape.w > DRAWING_WIDTH || shape.y + shape.h > DRAWING_HEIGHT)) return "A shape is outside the drawing canvas.";
	return null;
}
