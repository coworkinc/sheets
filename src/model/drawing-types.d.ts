export type DrawingTool = "select" | "rectangle" | "ellipse" | "line" | "arrow" | "freehand" | "text";
export type DrawingKind = Exclude<DrawingTool, "select">;
export type DrawingInk = "graphite" | "accent" | "success" | "warning" | "danger";
export type DrawingPoint = [number, number];

export type DrawingShape = {
	id: string;
	kind: DrawingKind;
	x: number;
	y: number;
	w: number;
	h: number;
	ink: DrawingInk;
	stroke: number;
	filled?: boolean;
	points?: DrawingPoint[];
	text?: string;
};

export type SheetDrawing = {
	id: string;
	title: string;
	at: { r: number; c: number };
	width: number;
	height: number;
	shapes: DrawingShape[];
};
