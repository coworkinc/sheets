export type SheetSnapshot = {
	id: string;
	revision: number;
	snapshot: {
		doc: { tabs: { id: string }[] };
		tabs: Record<string, [row: number, column: number, cell: { i?: string }][]>;
	};
};

export type CanvasViewport = {
	zoom: number;
	frozenRows: number;
	frozenColumns: number;
};
