"use client";

import { useEffect, useEffectEvent, useState } from "react";

export function useFileDrop(onDrop: (files: File[]) => void) {
	const [dragging, setDragging] = useState(false);
	const importFiles = useEffectEvent(onDrop);

	useEffect(() => {
		let depth = 0;
		function reset() {
			depth = 0;
			setDragging(false);
		}
		function onEnter(event: DragEvent) {
			if (event.dataTransfer?.types.includes("Files")) depth += 1;
		}
		function onOver(event: DragEvent) {
			if (!event.dataTransfer?.types.includes("Files")) return;
			if (event.defaultPrevented) {
				setDragging(false);
				return;
			}
			event.preventDefault();
			event.dataTransfer.dropEffect = "copy";
			setDragging(true);
		}
		function onLeave(event: DragEvent) {
			if (!event.dataTransfer?.types.includes("Files")) return;
			depth = Math.max(0, depth - 1);
			if (!depth) setDragging(false);
		}
		function onFileDrop(event: DragEvent) {
			reset();
			if (!event.dataTransfer?.types.includes("Files") || event.defaultPrevented) return;
			event.preventDefault();
			if (event.dataTransfer.files.length) importFiles(Array.from(event.dataTransfer.files));
		}

		window.addEventListener("dragenter", onEnter);
		window.addEventListener("dragover", onOver);
		window.addEventListener("dragleave", onLeave);
		window.addEventListener("dragend", reset);
		window.addEventListener("drop", onFileDrop);
		window.addEventListener("blur", reset);
		return () => {
			window.removeEventListener("dragenter", onEnter);
			window.removeEventListener("dragover", onOver);
			window.removeEventListener("dragleave", onLeave);
			window.removeEventListener("dragend", reset);
			window.removeEventListener("drop", onFileDrop);
			window.removeEventListener("blur", reset);
		};
	}, []);

	return dragging;
}
