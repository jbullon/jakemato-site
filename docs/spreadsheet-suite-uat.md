# Jakemato spreadsheet suite — first user acceptance test

Use fictional or approved non-sensitive test data only. No company/customer records, credentials or production exports. These tools run in a browser, but workplace policy still applies.

## Session

Recruit 3–5 people who handle spreadsheets or reports (including at least one Excel user). Give them the task descriptions and their expected outputs, not a click-by-click solution. Ask them to think aloud, note where they hesitate, and time each task. Test desktop Excel and one small-screen device separately. Each tester should record pass, fail or blocked, device/browser, steps, actual result, and any confusing text. Do not include real files or private data in feedback.

| Task | Expected result |
| --- | --- |
| Rescue: use the sample, enable trim, remove empty rows, and remove exact duplicates | Five data rows remain; order IDs such as 0012 are retained. Export Excel and reopen. |
| Fusion: load monthly report sample and preview combined rows | Sources align by corresponding header names rather than positions. Review mappings and export Excel. Check that repeated IDs are not silently deleted. |
| Dummy Data: generate customer support cases with a fixed seed and no intentional issues, twice | Same settings produce identical row values. Check action timestamp and time-to-action for a few records. |
| Compare: load ordinary sample and compare by Case Number / Case # | Added 1, removed 1, changed 2, unchanged 2, unresolved 0. Inspect 0001 (priority 2 → 1) and 0002 (empty action date → 2026-11-02 13:15:00). Row and column reorder does not create changes. |
| Compare: load sample with ID issues | Added 1, removed 1, changed 1, unchanged 2, unresolved rows 4. Repeated 0001 appears as three unresolved source rows, plus one blank identifier. |
| Compare: filter changed results; select field-level Excel export | Ordinary sample exports two field changes. Compare the workbook values with the on-screen details. |
| Report builder: generate a clean case dataset, add elapsed hours from Date/Time Opened to Date/Time Closed and export selected columns and first five data rows | Workbook contains five data rows and selected columns; elapsed hours are numeric; an unclosed case produces a blank, not zero. |
| Navigation and privacy: switch between tools, toggle dark mode, try one task on mobile | Controls are legible, navigation understandable; no account, payment, or spreadsheet upload required. |

## Launch criteria

- No incorrect comparison counts, silent data loss, broken downloads or unsafe formula execution.
- All critical workflows pass with the built-in samples, plus an independently prepared fictional Excel file.
- At least 4 of 5 testers can complete core tasks without guidance (or all if testing with 3).
- Record and prioritize confusing navigation or wording even if outputs are technically correct.

Run a second, focused UAT on reusable recipes once the save-and-rerun workflow exists. Do not build subscription billing until there is evidence of repeated use and interest in paying.
