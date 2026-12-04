# Instagram sync: setup

The sync fills in each post's Instagram numbers in the hub (Analytics → Content funnel) without anyone typing them: views at 24 hours, then after 7 days the views, likes, comments, shares, saves, followers and who commented. It also marks new posts as published, which sends the hub's "new post" alert. It's free: Meta's API and Google Apps Script cost nothing.

It reads the same numbers Meta Business Suite shows, through Meta's Instagram API (Business Suite itself has no API). LinkedIn numbers are still typed in by hand: LinkedIn only opens its page analytics to approved partners.

Takes about 30 minutes, once. You need:
- Admin access to the Facebook Page connected to FIESTA's Instagram (John and Esther have it). The Instagram account must be a Business or Creator account linked to that Page.
- The Google account that owns the Firebase project (it writes the numbers as you).

## 1. Make a Meta app
1. Go to developers.facebook.com → My Apps → Create app. Choose **Other** → **Business**. Name it "FIESTA Hub sync".
2. You don't need App Review: the app only reads accounts you manage, and it stays in development mode.

## 2. Get a Page token that doesn't expire
1. Open **Graph API Explorer** (developers.facebook.com/tools/explorer). Pick your app.
2. Under Permissions add: `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `business_management`. Click **Generate Access Token** and approve the FIESTA Page and Instagram account.
3. Turn that short-lived token into a long-lived one: open **Access Token Debugger** (the "i" next to the token → Open in Access Token Tool) → **Extend Access Token**. Copy the new token.
4. Back in Graph API Explorer, paste the long-lived token and run `me/accounts`. Find the FIESTA Page: its `access_token` is a **Page token that doesn't expire**. Copy it. This is `IG_TOKEN`.
5. Run `<page id>?fields=instagram_business_account` (use the Page's `id` from the last step). The `id` inside `instagram_business_account` is `IG_USER_ID`.

Keep the token private: it's a password for the Instagram account's data. Don't paste it into the hub, a chat, or any file in this repo.

## 3. Set up the script
1. Go to script.google.com while signed in to the Firebase owner's Google account → **New project**. Name it "FIESTA Instagram sync".
2. Project Settings (gear) → tick **Show "appsscript.json" manifest file in editor**. Set the time zone to Central Time.
3. In the editor, replace `appsscript.json` with `tools/appsscript.json` from this repo, and `Code.gs` with `tools/instagram-sync.gs`. Save.
4. Project Settings → **Script Properties** → add `IG_USER_ID` and `IG_TOKEN` from step 2.
5. Back in the editor, choose the function **setup** and press **Run**. Approve the permissions (it asks to reach external services and Firestore). It runs one sync right away and then every hour.

Check it worked: Analytics → Content funnel in the hub shows the recent posts with numbers, and the script's **Executions** page shows "Completed".

## When something goes wrong
- **"Meta: Error validating access token"**: the token was revoked (for example, the person who made it lost Page access). Make a new one (step 2) and update `IG_TOKEN`.
- **"Meta: Unsupported get request" or a version error**: set the Script Property `GRAPH_VERSION` to the current version shown in Graph API Explorer (for example `v24.0`).
- **"Firestore 403"**: run the script from a Google account that's an Owner or Editor on the Firebase project.

## Handing it over
The script runs as whoever set it up. To hand it over: the new owner makes their own copy (steps 3.1 to 3.5) with a token from their own Page access, and the old owner deletes their trigger (script.google.com → the project → Triggers).
