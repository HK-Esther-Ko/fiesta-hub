# FIESTA Media Hub

The FIESTA media team's internal site: content calendar, events and role charts, meetings and to-dos, team chat with @mentions, Drive folder links, SOPs and the team page.

- **Hosting:** GitHub Pages (static files, free)
- **Sign-in and data:** Firebase Auth (Google sign-in; for work addresses that aren't Google accounts, an emailed sign-in link or email + password) + Cloud Firestore, on the free Spark plan
- **No build step:** plain HTML/CSS/JS modules; edit a file, push, done

## Files

| File | What it is |
|---|---|
| `index.html` | Page shell: sign-in gate, sidebar, top bar, chat button |
| `app.js` | Entry: sign-in, menu, notifications, live data |
| `js/core.js` | Shared state, helpers, content rules (owners, statuses, events) |
| `js/*.js` | One file per page: home, calendar, requests, analytics (+ `funnel.js`, the content funnel), team, drive, sops, cycle (How we work), access, chat; plus `village.js`, `meeting.js`, `desktop.js` (desktop app and alerts) |
| `firebase.js` | Firestore/Auth wrapper and access helpers |
| `config.js` | Firebase project keys and bootstrap admin emails (**edit this**) |
| `firestore.rules` | Database security rules (**paste into Firebase**) |
| `styles.css` | Design tokens (orange primary, FIESTA orange / FoundHERs pink) and all layout |
| `assets/` | Logo and app icons |
| `manifest.webmanifest`, `sw.js` | Make the hub installable as a desktop app and show its desktop alerts |
| `tools/` | Google Apps Scripts: request emails (`email-hook.gs`) the Instagram sync (`instagram-sync.gs`, setup in `docs/INSTAGRAM-SYNC.md`) and the tracker-sheet sync (`sheet-sync.gs`, setup in `docs/SHEET-SYNC.md`) |

Not committed (see `.gitignore`): `data-export/` (team data for the first import, and the tracker export for Analytics → Import tracker), `claude-artifact/` (the earlier Claude prototype), `brand/` (source brand files), and any spreadsheet, note or document dropped into the folder.

## Access levels

Set per email on the **Access** page (admins only). Enforced by `firestore.rules`, not just the UI.

| Level | Can do |
|---|---|
| Admin | Edit the calendar, roles, SOPs, analytics, links and access; assign requests to anyone |
| Team member | See everything; edit their own profile (name, photo, contact email), their own tasks, and chat |

Admins add each email on the Access page first, linked to a team card. People can't pick or change their own role.

Only emails on the Access list (or in `ADMIN_EMAILS`) can sign in.

## First-time setup

1. **Firebase project.** console.firebase.google.com → Add project (Analytics off).
2. **Google sign-in.** Build → Authentication → Get started → Sign-in method → Google → Enable → Save.
   For work emails that aren't Google accounts: same page → Add new provider → Email/Password → turn on **Email/Password** and **Email link (passwordless sign-in)** → Save. A work-email account starts with "Verify your email": the link confirms the address, then the person sets a password.
3. **Database.** Build → Firestore Database → Create database → Production mode.
   Then **Rules** tab → paste `firestore.rules` → put your admin email(s) in `bootstrapAdmin()` (lowercase) → Publish.
4. **Web app keys.** Project settings → General → Your apps → Web (`</>`) → Register → copy the `firebaseConfig` values into `config.js`. Put the same admin email(s) in `ADMIN_EMAILS`.
5. **GitHub Pages.** Repo Settings → Pages → Deploy from a branch → `main` / root → Save. The site appears at `https://<user>.github.io/<repo>/`.
6. **Allow the domain.** Firebase → Authentication → Settings → Authorized domains → add `<user>.github.io`.
7. **Load the team's data.** Sign in as an admin → Access → Import data → choose `data-export/hub-data.json`.
8. **Add people.** Access → + Add email for each teammate, with their level.

## Handing over to a new owner

The hub lives in three places, and all three need the new owner. Do them in this order, then the old owner can step back.

1. **GitHub (the code and the site address):** Settings → Collaborators → add them, or Settings → General → Transfer ownership.
   Transferring moves the site address to `https://<new-user>.github.io/fiesta-hub/`: add that address in Firebase → Authentication → Settings → Authorized domains, and share the new link with the team.
2. **Firebase (sign-in and all the data):** Project settings → Users and permissions → Add member → Owner.
3. **Admin emails:** add their email to `ADMIN_EMAILS` (config.js) and `bootstrapAdmin()` (firestore.rules, then Publish). Optionally remove the previous owner's.
4. **In the hub:** Access page → make them Admin.
5. **Google Apps Scripts** (only the ones you set up): the request-email hook, the Instagram sync and the tracker-sheet sync run as the person who set them up. The new owner sets up their own copy (`docs/INSTAGRAM-SYNC.md`, "Handing it over"; `docs/SHEET-SYNC.md`) and the old owner deletes theirs.
6. **Meta (Instagram sync):** the new owner needs FIESTA's Instagram login to make a new token (no Facebook Page involved).

No data moves: the team's posts, numbers, requests and chat stay in the same Firebase project throughout.

## Notes

- Email (mentions, reminders, meeting to-dos) opens the sender's own mail app with the message filled in. Nothing is sent from a server.
- Headshots are resized to 480px and stored on the teammate's record (the free plan has no file storage).
- FIESTA meetups default to the 3rd Wednesday and FoundHERs to the 1st Tuesday of each month; change on Events → "<series> defaults".
- Firestore free tier: 50k reads / 20k writes per day, plenty for a team this size.

## Request emails (optional)
When an admin sends a request, the people on it get an in-app notification. For email too:
- **No setup:** the request form has "Also email them", which opens the sender's mail app with the request filled in.
- **Automatic, free:** deploy `tools/email-hook.gs` as a Google Apps Script web app (steps at the top of the file),
  then put its URL and key in `EMAIL_HOOK` in `config.js`. Mail only ever goes to the addresses listed in the script.
