"use client";

import { useCallback, useEffect, useRef } from "react";
import toast from "react-hot-toast";

export function useWorkbookNotice(workbookId: string) {
	const toastId = `sheets-notice:${workbookId}`;
	const activeId = useRef<string | null>(null);

	useEffect(() => {
		activeId.current = toastId;
		return () => {
			activeId.current = null;
			toast.remove(toastId);
		};
	}, [toastId]);

	return useCallback((message: string) => {
		if (activeId.current === toastId && message) toast(message, { id: toastId });
	}, [toastId]);
}
