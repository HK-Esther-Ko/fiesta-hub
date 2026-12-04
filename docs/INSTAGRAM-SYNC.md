# Instagram sync: setup

The sync fills in each post's Instagram numbers in the hub (Analytics → Content funnel) without anyone typing them: views at 24 hours, then after 7 days the views, likes, comments, shares, saves, followers and who commented. It also marks new posts as published, which sends the hub's "new post" alert. It's free: Meta's API and Google Apps Script cost nothing.

It reads the same numbers Meta Business Suite shows, through Meta's Instagram API (Business Suite itself has no API). LinkedIn numbers are still typed in by hand: LinkedIn only opens its page analytics to approved partners.

Takes about 20 minutes, once. It uses Meta's **Instagram API with Instagram login**, so no Facebook Page is needed. You need:
- FIESTA's Instagram login, and the account set to **Business** or **Creator** (Instagram app → profile → ☰ → Account type and tools).
- The Google account that owns the Firebase project (it writes the numbers as you).

## 1. Make a Meta app
1. Go to developers.facebook.com, logged in to Facebook as yourself (a personal profile, not the FIESTA Page). First time: follow "Get started" to register as a developer (free).
2. My Apps → **Create app**. Name it "FIESTA Hub sync".
3. Use case: choose **Manage messaging & content on Instagram** (or the Instagram API option the list offers). No App Review is needed: the app only reads FIESTA's own account.

## 2. Get the Instagram token
1. In the app's dashboard, open **Instagram → API setup with Instagram login**.
2. Under **Generate access tokens**, click **Add account** and log in with FIESTA's Instagram. Allow what it asks.
3. Click **Generate token** next to the account and copy it. This is `IG_TOKEN`. It lasts 60 days, and the script renews it every week by itself.

Keep the token private: it's a password for the Instagram account's data. Don't paste it into the hub, a chat, or any file in this repo.

## 3. Set up the script
1. Go to script.google.com while signed in to the Firebase owner's Google account → **New project**. Name it "FIESTA Instagram sync".
2. Project Settings (gear) → tick **Show "appsscript.json" manifest file in editor**. Set the time zone to Central Time.
3. In the editor, replace `appsscript.json` with `tools/appsscript.json` from this repo, and `Code.gs` with `tools/instagram-sync.gs`. Save.
4. Project Settings → **Script Properties** → add `IG_TOKEN` from step 2.
5. Back in the editor, choose the function **setup** and press **Run**. Approve the permissions (it asks to reach external services and Firestore). It runs one sync right away and then every hour.

Check it worked: Analytics → Content funnel in the hub shows the recent posts with numbers, and the script's **Executions** page shows "Completed".

## When something goes wrong
- **"Meta: Error validating access token"**: the token expired or was revoked (for example, the Instagram password changed). Make a new one (step 2) and update `IG_TOKEN`.
- **"Meta: Unsupported get request" or a version error**: set the Script Property `GRAPH_VERSION` to Meta's current version (for example `v24.0`).
- **"Firestore 403"**: run the script from a Google account that's an Owner or Editor on the Firebase project.

## Handing it over
The script runs as whoever set it up. To hand it over: the new owner makes their own copy (steps 3.1 to 3.5) with a new token (step 2), and the old owner deletes their trigger (script.google.com → the project → Triggers).
