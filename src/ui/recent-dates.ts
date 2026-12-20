export function createWorkbookDateFormatter(locale: string, timeZone: string, now: number) {
	const date = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone });
	const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: true, timeZone });
	const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
	const today = date.format(now);

	return (seconds?: number) => {
		if (!seconds) return "—";
		const timestamp = seconds * 1000;
		const elapsed = now - timestamp;
		if (elapsed >= 0 && elapsed < 3_600_000) {
			const minutes = Math.floor(elapsed / 60_000);
			return minutes ? relative.format(-minutes, "minute") : relative.format(0, "second");
		}
		const day = date.format(timestamp);
		return day === today ? time.format(timestamp) : day;
	};
}
