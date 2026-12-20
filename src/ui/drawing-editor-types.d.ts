import type { ComponentPropsWithoutRef, RefObject } from "react";
import type { DrawingKind, DrawingPoint, DrawingShape, DrawingTool, SheetDrawing } from "../model/drawing-types";
import type { Pos } from "./grid-utils";
import type { FeatureDialogProps } from "./workbook-feature-dialog-types";

export type DrawingRequest = { at: Pos; existing?: SheetDrawing };
export type DrawingDialogProps = FeatureDialogProps & { request: DrawingRequest };
export type DrawingGesture = { pointer: number; origin: DrawingPoint; points: DrawingPoint[]; id: string; tool: DrawingTool; original?: DrawingShape };
export type DrawingHistory = { past: DrawingShape[][]; shapes: DrawingShape[]; future: DrawingShape[][] };
export type DrawingCanvasProps = ComponentPropsWithoutRef<"svg"> & { shapes: DrawingShape[]; selected?: string; canvasRef?: RefObject<SVGSVGElement | null> };
export type DrawingShapeEditorProps = { shape: DrawingShape; update: (patch: Partial<DrawingShape>) => void };
export type DrawingToolItem = { id: "select" | DrawingKind; label: string; icon: React.ReactNode };
