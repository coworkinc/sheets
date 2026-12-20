# Sheets

Spreadsheet app for Mailflare. Formulas, history, sharing, comments, CSV import/export, quote import from mail, and an AI review flow (assistant proposes, a person applies).

- Cells live in 128-row blocks; every edit is a typed op in an ordered log with its inverse (history, undo, restore).
- Calc engine (`src/engine`) is pure TypeScript, shared by browser and server.
- Not in v1: charts, pivots, XLSX, merged cells, protected ranges, dynamic arrays, live co-editing socket (polls every 2.5 s).

## Features added after the first release

- **Charts** (column, bar, line, area, pie, donut, scatter, combo, histogram): Insert → Chart. Setup and Customize cover stacking, 100% stacked, smooth and stepped lines, legend, titles, data labels, gridlines, and axis bounds. Drag the top bar to move and the corner to resize. Double-click to edit.
- **Pivot tables**: Insert → Pivot table. Writes a `PIVOT(...)` formula in a new tab.
- **Dynamic arrays**: `FILTER`, `SORT`, `SORTBY`, `UNIQUE`, `SEQUENCE`, `TRANSPOSE`, `HSTACK`, `VSTACK`, `TEXTSPLIT`.
- **Merged cells** and **protected ranges** (owner only can edit inside; enforced on the server).
- **Refresh values from mail**: re-reads the messages behind cells, shows a diff, you apply it. Manual only.
- **Mail merge**: one message per row, preview and an explicit confirmation, 100 messages at most.
- **Files**: open .xlsx, .xls (BIFF8), .ods, .numbers, .csv/.tsv, Google Sheets links shared with "anyone with the link". Download .xlsx, CSV, TSV.
