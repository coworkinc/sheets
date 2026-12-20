import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";
import mailflareConfig from "../../playwright.config";

const mailflareRoot = resolve(__dirname, "../..");

export default defineConfig({
	...mailflareConfig,
	testDir: "./tests/e2e",
	outputDir: resolve(mailflareRoot, "test-results/sheets"),
	webServer: [mailflareConfig.webServer ?? []].flat().map((server) => ({
		...server,
		cwd: mailflareRoot,
	})),
});
