export function sheetLink(value: string | undefined): string | undefined {
	const text = value?.trim();
	if (!text || text.length > 2048) return;
	try {
		const url = new URL(text);
		if (["https:", "http:", "mailto:"].includes(url.protocol) && url.href.length <= 2048) return url.href;
	} catch {
		// Invalid or unsupported URL.
	}
}
