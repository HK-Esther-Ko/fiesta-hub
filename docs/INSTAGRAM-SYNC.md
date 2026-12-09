# Instagram sync: setup

The sync fills in each post's Instagram numbers in the hub (Analytics → Sheet) without anyone typing them: views at 24 hours, then after 7 days the views, likes, comments, shares, saves, followers and who commented. It also marks new posts as published, which sends the hub's "new post" alert. It's free: Meta's API and Google Apps Script cost nothing.

It reads the same numbers Meta Business Suite shows, through Meta's Instagram API (Business Suite itself has no API). LinkedIn numbers are still typed in by hand: LinkedIn only opens its page analytics to approved partners.

This setup was done in December 2026. It uses a **system user token** from FIESTA's Meta business portfolio. The token never expires and isn't tied to anyone's personal Facebook password. You need:
- Admin access to FIESTA's business portfolio, which owns the FIESTA.Community Page and the fiesta.community Instagram account.
- The Google account that owns the Firebase project. The script writes the numbers as this account.

## 1. The Meta app
1. developers.facebook.com → My Apps → **Create app** under FIESTA's business portfolio. Name: "FIESTA Hub". Use case: **Manage messaging & content on Instagram**.
2. Use cases → that use case → **Customize** → under *API setup with Facebook login*, add these permissions: `instagram_basic`, `instagram_manage_insights`, `instagram_manage_comments`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `business_management`.

## 2. The system user and its token
1. business.facebook.com → Settings → **Users → System users** → **Add**. Name: `hub-sync`. Role: **Employee**. Admin needs the person creating it to have been a portfolio admin for 7 days, and Employee is enough.
2. `hub-sync` → **Assign assets**. Give **full control** of three assets:
   - the FIESTA.Community Page
   - the fiesta.community Instagram account
   - the FIESTA Hub app (Accounts → Apps → FIESTA Hub → Assign people)
3. `hub-sync` → **Generate token**. App: FIESTA Hub. Expiry: **Never**. Tick the permissions from step 1.2. Before you generate, check that no "permissions not added to the app" warning is showing. Copy the token.

Keep the token private. It's a password for the Page's and the Instagram account's data. Don't paste it into the hub, a chat, or any file in this repo.

## 3. The script
1. Sign in to script.google.com with the Firebase owner's Google account → **New project**. Name it "Fiesta Instagram Sync".
2. Project Settings (gear) → tick **Show "appsscript.json" manifest file in editor**.
3. In the editor:
   - Replace `appsscript.json` with `tools/appsscript.json` from this repo.
   - Replace `Code.gs` with `tools/instagram-sync.gs`.
   - Save.
4. Project Settings → **Script Properties** → add `IG_TOKEN` with the token from step 2. You don't need the Instagram account ID: the script finds it through the Page.
5. Back in the editor, pick **setup** in the function list (not another function) and press **Run**. Approve the permissions. It runs one sync right away and then every hour.

To check it worked:
- The log shows `Instagram account ID: …` and then "Execution completed".
- Triggers lists `syncInstagram`, hourly.
- The hub's Sheet shows recent Instagram posts with links and numbers.

## When something goes wrong
- **"Meta: Error validating access token"**: the token was revoked, or `hub-sync` lost an asset. Generate a new one (step 2.3) and update `IG_TOKEN`.
- **Views/saves/shares stay empty**: the token is missing `instagram_manage_insights`. Add it to the app (step 1.2), generate a new token, and update `IG_TOKEN`.
- **"Couldn't find an Instagram account through this token"**: give `hub-sync` the Page and the Instagram account (step 2.2).
- **"Meta: Unsupported get request" or a version error**: set the Script Property `GRAPH_VERSION` to Meta's current version (for example `v24.0`).
- **"Firestore 403"**: run the script from a Google account that's an Owner or Editor on the Firebase project.

## Handing it over
The token belongs to the business portfolio, not to a person, so it keeps working when people leave. Add at least one more admin to the portfolio so FIESTA never gets locked out. To move the script to another Google account, the new owner makes their own copy (steps 3.1 to 3.5), and the old owner deletes their trigger (script.google.com → the project → Triggers).
