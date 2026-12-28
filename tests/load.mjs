import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const here = join(root, "extensions/plugin-sheets/src");

/** Bundles the pure parts of the app (no host imports) so tests run under plain node. */
export async function load(name, entry) {
	const directory = mkdtempSync(join(root, "node_modules", "sheets-test-" + name + "-"));
	after(() => rmSync(directory, { recursive: true, force: true }));
	await build({ stdin: { contents: entry, resolveDir: here, sourcefile: name + ".ts" }, outfile: join(directory, "entry.mjs"), bundle: true, platform: "node", format: "esm", target: "node24", tsconfig: join(root, "tsconfig.json"), packages: "external", logLevel: "silent" });
	return import(pathToFileURL(join(directory, "entry.mjs")).href);
}
