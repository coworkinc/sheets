import { DRAWING_HEIGHT, DRAWING_POINT_LIMIT, DRAWING_WIDTH, createDrawingShape, fitDrawingShape } from "../model/drawings";
import type { DrawingPoint, DrawingShape } from "../model/drawing-types";
import type { DrawingGesture, DrawingHistory } from "./drawing-editor-types";

export function drawingPoint(svg: SVGSVGElement, x: number, y: number): DrawingPoint {
	const transform = svg.getScreenCTM();
	const point = transform ? new DOMPoint(x, y).matrixTransform(transform.inverse()) : { x: 0, y: 0 };
	return [Math.max(0, Math.min(DRAWING_WIDTH, Math.round(point.x))), Math.max(0, Math.min(DRAWING_HEIGHT, Math.round(point.y)))];
}

export function drawingGestureShape(gesture: DrawingGesture, point: DrawingPoint): DrawingShape | null {
	const [x, y] = gesture.origin;
	if (gesture.original) return fitDrawingShape({ ...gesture.original, x: gesture.original.x + point[0] - x, y: gesture.original.y + point[1] - y });
	if (gesture.tool === "select") return null;
	if (gesture.tool === "freehand") {
		const last = gesture.points.at(-1)!;
		if (Math.hypot(point[0] - last[0], point[1] - last[1]) >= 3) {
			if (gesture.points.length === DRAWING_POINT_LIMIT) gesture.points = gesture.points.filter((_, index) => index % 2 === 0);
			gesture.points.push(point);
		}
		return gesture.points.length > 1 ? createDrawingShape(gesture.id, gesture.tool, gesture.points) : null;
	}
	const end: DrawingPoint = (gesture.tool === "line" || gesture.tool === "arrow") && point[0] === x && point[1] === y
		? [x + (x < DRAWING_WIDTH - 80 ? 80 : -80), y] : point;
	return createDrawingShape(gesture.id, gesture.tool, [gesture.origin, end]);
}

export function recordDrawingEdit(history: DrawingHistory, shapes: DrawingShape[]): DrawingHistory {
	return { past: [...history.past.slice(-39), history.shapes], shapes, future: [] };
}

export function stepDrawingHistory(history: DrawingHistory, undo: boolean): DrawingHistory {
	if (undo) {
		const shapes = history.past.at(-1);
		return shapes ? { past: history.past.slice(0, -1), shapes, future: [history.shapes, ...history.future] } : history;
	}
	const [shapes, ...future] = history.future;
	return shapes ? { past: [...history.past, history.shapes], shapes, future } : history;
}
