# Sheets

Sheets is a collaborative spreadsheet app for Mailflare. Start from a blank grid, a template, or a file, then work with formulas, share sheets, and review changes together.

## Home

![Sheets home showing templates and recent spreadsheets](screenshots/sheets-home.png)

## Sheet editor

![Sheets editor showing a supplier quote comparison with the total formula selected](screenshots/sheet-editor.png)

## Features

- **Charts** (column, bar, line, area, pie, donut, scatter, combo, histogram): Insert → Chart. Setup and Customize cover stacking, 100% stacked, smooth and stepped lines, legend, titles, data labels, gridlines, and axis bounds. Drag the top bar to move and the corner to resize. Double-click to edit.
- **Pivot tables**: Insert → Pivot table. Writes a `PIVOT(...)` formula in a new tab.
- **Dynamic arrays**: `FILTER`, `SORT`, `SORTBY`, `UNIQUE`, `SEQUENCE`, `TRANSPOSE`, `HSTACK`, `VSTACK`, `TEXTSPLIT`.
- **Merged cells** and **protected ranges** (owner only can edit inside; enforced on the server).
- **Collaboration** includes viewer, commenter, and editor roles, live updates, and version history with restore.
- **Files** include imports from XLSX, XLS (BIFF8), ODS, Numbers, CSV, TSV, and Google Sheets links shared with “anyone with the link.” Export to XLSX, CSV, TSV, or a values-only ODS file.
- **Mail and AI** are optional. With Email enabled, import and refresh quote data from messages or preview a mail merge of up to 100 recipients. With the Mailflare assistant configured, review suggested edits before applying them.

## Requirements

Sheets uses Mailflare for sign-in, storage, and updates. You can run a dedicated Mailflare instance with Sheets as its only app or add Sheets to an installation you already use.

The instructions below use Sheets `0.1.0` once its release is published. Use a Mailflare build with the real-time plugin SDK and Sheets toolbar support added after the `v0.6.2` release. Check [Sheets releases](https://github.com/coworkinc/sheets/releases) for the compatible Mailflare version when the tag is available.

## Install as the only app

This example builds a dedicated Docker instance with SQLite and storage in a persistent volume. The SMTP connector handles Mailflare system mail, such as password resets. Sheets opens as the landing page after sign-in.

1. Clone [Mailflare](https://github.com/coworkinc/mailflare), check out a compatible version, and run `cp .env.docker.example .env.docker` from that checkout. Set `SMTP_URL` for your relay and `SMTP_INBOUND_PORT=0` in `.env.docker`.
2. Put this configuration in the deployment's `mailflare.config.json`.

   ```json
   {
     "entry": "sheets",
     "plugins": {
       "coworkinc/sheets": "0.1.0",
       "email-smtp": "1.0.0"
     }
   }
   ```

3. Build from source with the plugin preset cleared so the image follows your plugin list, then start the container.

   ```sh
   docker compose build --build-arg MAILFLARE_PLUGINS_PRESET=
   docker compose up -d
   ```

4. Open `http://localhost:3000/setup` and create your admin account. Open `/sheets` to start a sheet. For volumes, HTTPS, and other settings, see the [Mailflare Docker guide](https://github.com/coworkinc/mailflare/blob/main/docs/deploy-docker.md).

## Add Sheets to an existing Mailflare installation

1. In the `plugins` object of the installation's `mailflare.config.json`, add `"coworkinc/sheets": "0.1.0"`. Keep your existing entries and landing page. If `plugins` is empty or missing, first list the plugins your installation uses, because a nonempty list becomes the complete list for the build.
2. Rebuild and redeploy the installation. For a source-built Docker deployment, use the two commands above. On other runtimes, use your usual Mailflare build and deployment process. Mailflare downloads the tagged plugin and applies its database migrations.
3. Open **Sheets** from the apps menu or visit `/sheets`. If Sheets is switched off, turn it on in **Admin → System**. Keep Email enabled if you want to import from messages or use mail merge. See the [Mailflare plugin installation guide](https://github.com/coworkinc/mailflare/blob/main/docs/releasing-a-plugin.md#install-a-release).

## Browser tests

With Sheets enabled and checked out at `extensions/plugin-sheets`, run these commands from the Mailflare checkout. The suite seeds a demo account, so use disposable local storage.

```sh
npx playwright install chromium
MAILFLARE_TEST_STATE_PATH="$(mktemp -d)" npm run test:e2e -- --config extensions/plugin-sheets/playwright.config.cts
```
