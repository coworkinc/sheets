"use client";

import { cn } from "@mailflare/plugin-sdk/ui";
import { DRAWING_HEIGHT, DRAWING_WIDTH } from "../model/drawings";
import type { DrawingShape } from "../model/drawing-types";
import type { DrawingCanvasProps } from "./drawing-editor-types";

const INK = { graphite: "text-fg", accent: "text-accent-strong", success: "text-success", warning: "text-warning", danger: "text-danger" };

function DrawingObject({ shape }: { shape: DrawingShape }) {
	const { id, kind, x, y, w, h, ink, filled, stroke } = shape;
	const paint = { stroke: "currentColor", strokeWidth: stroke, fill: filled ? "currentColor" : "transparent", fillOpacity: filled ? 0.2 : 0, strokeLinejoin: "round" as const };
	const points = shape.points?.map(([px, py]) => [px * w / 1000, py * h / 1000]) ?? [];
	const start = points.at(-2);
	const end = points.at(-1);
	const angle = end && start ? Math.atan2(end[1] - start[1], end[0] - start[0]) * 180 / Math.PI : 0;
	return (
		<g data-drawing-shape={id} transform={`translate(${x} ${y})`} className={INK[ink]}>
			{kind === "rectangle" && <rect width={w} height={h} {...paint} />}
			{kind === "ellipse" && <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...paint} />}
			{kind === "text" && <>
				<rect width={w} height={h} fill="transparent" />
				<text x={5} y={Math.min(h, 22)} fill="currentColor" className="font-sans text-lg">{shape.text?.split("\n").map((line, index) => (
					<tspan key={index} x={5} dy={index ? "1.2em" : undefined}>{line}</tspan>
				))}</text>
			</>}
			{(kind === "line" || kind === "arrow" || kind === "freehand") && <>
				<polyline fill="none" stroke="transparent" strokeWidth={Math.max(12, stroke)} points={points.map((point) => point.join(",")).join(" ")} />
				<polyline fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" points={points.map((point) => point.join(",")).join(" ")} />
				{kind === "arrow" && end && <path transform={`translate(${end[0]} ${end[1]}) rotate(${angle}) scale(${Math.max(1, stroke / 3)})`} d="M -11 -5 L 0 0 L -11 5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />}
			</>}
		</g>
	);
}

export function DrawingCanvas({ shapes, selected, canvasRef, className, ...props }: DrawingCanvasProps) {
	const active = shapes.find(({ id }) => id === selected);
	return (
		<svg ref={canvasRef} viewBox={`0 0 ${DRAWING_WIDTH} ${DRAWING_HEIGHT}`} className={cn("block overflow-hidden", className)} {...props}>
			<rect width={DRAWING_WIDTH} height={DRAWING_HEIGHT} className="fill-surface" />
			{shapes.map((shape) => <DrawingObject key={shape.id} shape={shape} />)}
			{active && <rect pointerEvents="none" x={active.x} y={active.y} width={active.w} height={active.h} fill="none" className="stroke-accent-strong" strokeDasharray="5 3" />}
		</svg>
	);
}
