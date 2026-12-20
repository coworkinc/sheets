import { apiFetch, translate, useLanguage } from "@mailflare/plugin-sdk/ui";

export class SheetsRequestError extends Error {
	constructor(message: string, readonly status: number) {
		super(message);
	}
}

export async function sheetsApi<T>(path: string, method = "GET", value?: unknown, signal?: AbortSignal): Promise<T> {
	const response = await apiFetch("/api/sheets" + path, {
		method,
		cache: "no-store",
		signal,
		...(value === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) }),
	});
	const result = await response.json().catch(() => null);
	if (!response.ok) throw new SheetsRequestError((result as { error?: string } | null)?.error || "Sheets could not complete this request.", response.status);
	return result as T;
}

export const issueText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");

/** Plugin text is English; a language bundle can be added to `strings` keyed by the English text. */
const strings = { en: {} as Record<string, string> };

export function useT() {
	const { locale } = useLanguage();
	return (text: string, values?: Record<string, string | number>) => translate(strings, locale, text, values);
}

export function useLocale() {
	return useLanguage().locale;
}
