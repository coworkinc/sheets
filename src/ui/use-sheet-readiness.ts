import { startTransition, useEffect, useState } from "react";

export function useSheetReadiness(tabId: string | undefined) {
	const [renderedTabId, setRenderedTabId] = useState(tabId);
	if (renderedTabId === undefined && tabId !== undefined) setRenderedTabId(tabId);

	useEffect(() => {
		if (tabId === undefined || tabId === renderedTabId) return;
		let render = 0;
		const paint = requestAnimationFrame(() => {
			// Give the selected tab and blank grid a frame before preparing its cells.
			render = requestAnimationFrame(() => {
				startTransition(() => setRenderedTabId(tabId));
			});
		});
		return () => {
			cancelAnimationFrame(paint);
			cancelAnimationFrame(render);
		};
	}, [tabId, renderedTabId]);

	return tabId === renderedTabId;
}
