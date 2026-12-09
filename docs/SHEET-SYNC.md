# Hub → Content Funnel Tracker (Google Sheet)

`tools/sheet-sync.gs` lives inside Tayo's tracker sheet and copies the hub's posts and numbers into it.
The hub is the source; the sheet follows it.

The team edits everything on the hub; the sheet is its copy, refreshed every 5 minutes.

**What it changes** (for a column the hub keeps, the hub's value wins)
- **Content Log**: one row per Instagram / LinkedIn post that has gone live, matched by Hub ID (column AD), then Link, then date + title; a post with no row gets a new one at the bottom.
  Columns A–P (date, channel, format, title, founder, event date, pillar, link and the numbers), X Manual winner, Y–Z Repurpose, AB Notes. Owner (AA) is filled only when empty.
  Edit them on the hub: Analytics → Sheet → All columns.
- **Newsletter**: one row per newsletter issue on the calendar, with the Mailchimp numbers typed on the hub (Analytics → Newsletter → Newsletter numbers).
- **Instagram Monthly**: the monthly totals from Analytics → Monthly (columns B–F, H, I).
- **Settings**: channels, formats and pillars the hub uses join the dropdown lists.

**What it never does**: delete a row, write a blank over a filled cell, or touch a formula (scores, medians, winners, ranks, rates).

## Setup (once, ~5 minutes)
Use the Google account that owns the Firebase project (it reads the hub as that account). It needs edit access to the sheet.

1. Open the tracker sheet → **Extensions → Apps Script**.
2. Project Settings (gear) → tick **Show "appsscript.json" manifest file**. Back in Editor, open `appsscript.json` and replace it with `tools/appsscript.sheet.json`.
3. Replace `Code.gs` with `tools/sheet-sync.gs`. Save.
4. Reload the sheet. A **Fiesta Hub** menu appears (allow the permissions the first time).
5. **Fiesta Hub → Preview the sync**. Nothing is written except a **Sync preview** tab listing every new row and changed cell. Check it.
6. **Fiesta Hub → Sync now**. Then **Sync every 5 minutes** to keep it following the hub. (You can delete the Sync preview tab.)

Before the first sync, File → Version history → Name current version ("before hub sync") gives an easy way back.

**Stop**: Fiesta Hub → Stop syncing. **Hand over**: the new owner repeats the setup, the old owner runs Stop syncing.
