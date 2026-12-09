# Hub → Content Funnel Tracker (Google Sheet)

`tools/sheet-sync.gs` lives inside Tayo's tracker sheet and copies the hub's posts and numbers into it.
The hub is the source; the sheet follows it.

**What it changes**
- **Content Log**: one row per Instagram / LinkedIn post that has gone live. A row is matched by Hub ID (column AD), then by Link, then by date + title; a post with no row gets a new one at the bottom.
  Numbers (views, followers, likes, comments, shares, saves, clicks) are filled when the hub has them.
  Text (channel, format, title, founder, pillar, owner) is filled only when the cell is empty.
- **Instagram Monthly**: the monthly totals from Analytics → Monthly (columns B–F, H, I).
- **Settings**: adds "LinkedIn" to the Channel list.

**What it never does**: delete a row, clear a cell, overwrite something someone typed, or touch a formula (scores, winners, ranks, G and J in Monthly).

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
