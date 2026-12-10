# Going live: the customer app API on the live ShineStaff server

The live server (`shinestaff-backend` on Render) runs the `main` branch. The customer app's API
(`/api/app/v1`), the App Inbox in the admin panel and the worker actions for app jobs are only on the
`customer-app-api` branch, which is not deployed live yet. This is the plan for taking it live without
breaking the team's daily work.

The live server is the team's real system (admins, workers, jobs). Every step that touches it is done by
the owner or with the owner watching, at a quiet time (after 6 PM or on a Sunday morning).

Order: **0 → 1 → 2 → 3 → 4 → 5 → 6**. Don't skip ahead.

---

## 0. Checks before anything else (owner, 10 minutes)

| Check | Where | What it should be |
|---|---|---|
| Staging and live use **different databases** | Render → each service → Environment → `MONGO_URI` (look at the database name after the last `/`; don't copy the value anywhere) | Different. If they are the same, stop: staging test customers and bookings are mixed into live data and must be cleaned up first. |
| `JWT_SECRET` is set on **live** | Render → `shinestaff-backend` → Environment | Present and long (32+ random characters). See the warning below. |
| Who can deploy | Render → `shinestaff-backend` → Settings | Auto-deploy from `main`. Note this: merging into `main` **is** the deploy. |

**Warning: JWT_SECRET.** The code on `main` falls back to a fixed secret written in the code when
`JWT_SECRET` is not set. The new code refuses to start without it (a secret in the code lets anyone who
reads the code sign an admin login). So:

- If live **has** `JWT_SECRET`: nothing changes, nobody is logged out.
- If live **does not have** it: the new deploy would not start. Set a new long random value **before**
  the merge. Everyone (admins, workers) is logged out once and logs in again. Tell the team first.

## 1. Backup (owner, before the merge)

In MongoDB Atlas → the live cluster → **Backup**: take an on-demand snapshot, or, on the free tier
(no snapshots), run a `mongodump` of the live database to a laptop folder that is not in any git
repository. Write down the time. If anything goes wrong in step 4, this is the way back.

## 2. Live server settings (owner, on Render, before the merge)

Add these to `shinestaff-backend` → Environment. Values are secrets: they go only into Render, never
into chat, code or git.

| Name | Value | Notes |
|---|---|---|
| `JWT_SECRET` | only if missing (see step 0) | |
| `FIREBASE_SERVICE_ACCOUNT` | the Firebase service-account JSON, whole | Same Firebase project as staging (`cleancruisers-53282`) is fine. |
| `PUBLIC_BASE_URL` | `https://shinestaff-backend.onrender.com` | Used in invoice links. |
| `INVOICE_LINK_SECRET` | a new long random value | Set once, never change it, or invoice links already sent stop opening. Not the staging one. |
| `INVOICE_LINK_BASE` | `https://cleancruisers.in/invoice` | Invoice links customers see go through the website (short, our own name). Set it only after the website with the `/invoice/*` rule is live; until then leave it out and links use the server address. Check: open an invoice link from the App Inbox and the PDF opens. |
| `CORS_ORIGINS` | the live admin site address on Vercel, e.g. `https://<admin-site>.vercel.app` | Exact address, no trailing `/`. If the admin panel stops loading data after the deploy, this is the first thing to check. Leaving it empty works but lets any website call the server. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | a new pair (`npx web-push generate-vapid-keys`) | Browser notifications for admins and workers. Optional for day one. |

**Never on live:** `APP_AUTH_DEV`, `APP_ENV=staging`, `NODE_ENV=staging`. With either of the first
two, anyone could log in as any phone number.

Plan: switch `shinestaff-backend` from Free to **Starter ($7/month)** now or on the first real booking.
On Free, the server sleeps; the first customer after a quiet spell waits 30–60 seconds, and the 30-second
WhatsApp queue and the reminders stop while it sleeps.

## 3. Merge (developer, owner approves)

1. Open a pull request `customer-app-api` → `main` on GitHub. Don't merge it yet.
2. Read the diff once more for anything that changes how existing jobs, workers or admins behave:
   `backend/src/models/Job.ts`, `controllers/jobController.ts`, `controllers/qrController.ts`,
   `middleware/auth.ts`, `frontend/src/pages/WorkerJobs.tsx`, `frontend/src/App.tsx`.
   New Job fields have defaults, so existing jobs keep working; confirm that while reading.
3. Run the backend tests (`npm --prefix backend test`, local throw-away database) and build both sides
   (`npm --prefix backend run build`, `npm --prefix frontend run build`). All must pass.
4. Owner merges the pull request at the agreed quiet time. Render deploys the backend from `main`;
   Vercel deploys the admin panel from `main`.

## 4. Right after the deploy (developer + owner, 30 minutes)

Watch Render → `shinestaff-backend` → Logs while it starts. Expected lines:

- `[app] Seeded customer-app data: …` (first start only: services, plans, coupons, app settings).
- No `JWT_SECRET is not set`, no `FIREBASE` error.
- A `[security] CORS_ORIGINS is not set` warning means step 2 was missed.

Then check, in this order:

1. **Expected once:** if the QR security password on live is still the old default (`admin123`), the
   admin is let in and asked to set a new one on the QR screen. Set it; `admin123` is no longer accepted.
2. **The team's normal work still works.** Admin logs in, the job list loads, a worker logs in and sees
   their jobs, a QR scan or attendance works. If any of these break, roll back (step 7) first, debug later.
3. `GET https://shinestaff-backend.onrender.com/api/app/v1/config` answers with working hours.
4. A fake login is refused: a request with `Authorization: Bearer dev:9000000009` must answer
   `AUTH_REQUIRED`, not bookings. If it answers bookings, `APP_AUTH_DEV` is set: remove it at once.

## 5. Live data before any customer (owner, in the admin panel)

The first start copies the catalog from the app's own price list. Before the app is public:

- **App Catalog & Rules:** check every service price, extra, plan and coupon. Turn off anything not
  offered yet. These are the prices customers will see and pay.
- **App settings:** fill the support WhatsApp number (empty on staging), working hours, areas served.
- **WhatsApp:** add the CleanCruisers phone number ID and access token in the admin settings once the
  Meta WhatsApp setup is done. Until then, messages wait in the queue and are not sent.
- **Workers:** make sure each worker has company, weekly off, home location and the Detailing tick, as
  on staging.

## 6. Production app build and a real test (developer, then owner)

Build the Play Store bundle against the live server, with Firebase, **without** `DEV_LOGIN`:

```
flutter build appbundle --release --dart-define=API_BASE_URL=https://shinestaff-backend.onrender.com/api/app/v1 --dart-define-from-file=dart_defines/firebase.json
```

Upload it to Play Console → **Internal testing** only. Install from the internal-testing link on a
team phone and do one full booking with a team member's own number: book, admin confirms, worker on the
way, start with a photo, complete with UPI, invoice opens. Then cancel one booking and delete one test
account. Only after this goes well, move on to the Play Store review and the public release.

After the first internal-testing upload, add the Play **App signing** SHA-1 and SHA-256 to Firebase
(Project settings → Android app → Add fingerprint) and link the Cloud project for Play Integrity
(Play Console → App integrity), so customers don't see the reCAPTCHA page.

## 7. If something breaks: rollback

- **Code:** Render → `shinestaff-backend` → Events → the previous deploy → **Rollback**. The old
  version ignores the new app fields, so it runs on the same database (app jobs already in the "on the
  way" or "missed" state can't be edited by the old admin panel until the new version is back). Revert the merge on `main`
  afterwards, so the next push doesn't deploy it again.
- **Data:** restore the step 1 backup only if data was actually damaged, and only with the owner;
  a restore loses everything written after the backup time.
- **Admin site:** Vercel → the project → Deployments → the previous one → **Promote to production**.
