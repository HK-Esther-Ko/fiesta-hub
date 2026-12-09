# Instagram sync: setup

The sync fills in each post's Instagram numbers in the hub (Analytics → Content funnel) without anyone typing them: views at 24 hours, then after 7 days the views, likes, comments, shares, saves, followers and who commented. It also marks new posts as published, which sends the hub's "new post" alert. It's free: Meta's API and Google Apps Script cost nothing.

It reads the same numbers Meta Business Suite shows, through Meta's Instagram API (Business Suite itself has no API). LinkedIn numbers are still typed in by hand: LinkedIn only opens its page analytics to approved partners.

Takes about 20 minutes, once. New Meta apps can no longer use "API setup with Instagram login", so this uses the
**Instagram API with Facebook login**: FIESTA's Instagram is linked to FIESTA's Facebook Page, and a never-expiring
Page token reads it. You need:
- FIESTA's Instagram set to **Business** or **Creator** and linked to FIESTA's Facebook Page.
- A personal Facebook profile with **full control** of FIESTA's Facebook Page (Page → Settings → Page access → add the person). The app is made with that profile.
- The Google account that owns the Firebase project (it writes the numbers as you).

## 1. Make a Meta app
1. developers.facebook.com → My Apps → **Create app**, name "FIESTA Hub sync". Use case: **Manage messaging & content on Instagram**.
2. Business portfolio: if asked, make a new one (any name, unverified is fine; "Start verification" isn't needed: the app only reads FIESTA's own account).
3. Use cases → Customize → Permissions and features: add `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement` (and `business_management` if the token step asks for it).

## 2. Get a never-expiring Page token
1. Tools → **Graph API Explorer**. Meta App: "FIESTA Hub sync". User or Page: **User token**. Add the permissions above → **Generate Access Token** → log in, choose FIESTA's Page and Instagram account, allow.
2. Click the ⓘ next to the token → **Open in Access Token Tool** → **Extend Access Token** → copy the long-lived token it shows.
3. Back in the Explorer, paste that long-lived token into the token box and run `me/accounts`. In the result, copy the `access_token` of FIESTA's Page. This is `IG_TOKEN`.
4. Optional check: paste it into the Access Token Debugger; **Expires** should say **Never**.

Keep the token private: it's a password for the Page's and Instagram account's data. Don't paste it into the hub, a chat, or any file in this repo.

## 3. Set up the script
1. Go to script.google.com while signed in to the Firebase owner's Google account → **New project**. Name it "FIESTA Instagram sync".
2. Project Settings (gear) → tick **Show "appsscript.json" manifest file in editor**. Set the time zone to Central Time.
3. In the editor, replace `appsscript.json` with `tools/appsscript.json` from this repo, and `Code.gs` with `tools/instagram-sync.gs`. Save.
4. Project Settings → **Script Properties** → add `IG_TOKEN` from step 2.
5. Back in the editor, choose the function **setup** and press **Run**. Approve the permissions (it asks to reach external services and Firestore). It runs one sync right away and then every hour.

Check it worked: Analytics → Content funnel in the hub shows the recent posts with numbers, and the script's **Executions** page shows "Completed".

## When something goes wrong
- **"Meta: Error validating access token"**: the token was revoked (for example, the person who made it lost access to the Page or changed their Facebook password). Make a new one (step 2) and update `IG_TOKEN`.
- **"has no Instagram professional account linked"**: the token is for a different Page; use FIESTA's Page token from `me/accounts`.
- **"Meta: Unsupported get request" or a version error**: set the Script Property `GRAPH_VERSION` to Meta's current version (for example `v24.0`).
- **"Firestore 403"**: run the script from a Google account that's an Owner or Editor on the Firebase project.

## Handing it over
The script runs as whoever set it up. To hand it over: the new owner makes their own copy (steps 3.1 to 3.5) with a new token (step 2), and the old owner deletes their trigger (script.google.com → the project → Triggers).
