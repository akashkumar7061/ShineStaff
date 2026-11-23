# Staging: a safe copy of ShineStaff for testing the app

A staging server is a second copy of the ShineStaff backend with its **own database**. The team uses it
for the dry run before launch: real phones, the real admin panel, test logins without SMS, and no risk to
live data or real customers.

Nothing here touches the live server or the live database.

## 1. Database

In MongoDB Atlas, use a separate database for staging, for example `shinestaff_staging` (a new cluster,
or the same cluster with a different database name in the connection string). Never point staging at the
live database.

## 2. Server on Render

Create a second Web Service from the same repository and branch (`customer-app-api` until it is merged):

- Root directory `backend`, build `npm install && npm run build`, start `npm start` (as in `render.yaml`).
- The free plan is fine for staging (it sleeps when idle; the first call after a pause is slow).

Environment variables:

| Name | Value |
|---|---|
| `MONGO_URI` | the **staging** database connection string |
| `JWT_SECRET` | a new random value of 32+ characters (not the live one) |
| `APP_ENV` | `staging` |
| `APP_AUTH_DEV` | `true`: allows test logins (any phone, OTP 123456, no SMS) |
| `SEED_ADMIN_PASSWORD` | a password for the first admin (log in with mobile 9876543210) |
| `PUBLIC_BASE_URL` | this staging service's own address, e.g. `https://shinestaff-staging.onrender.com` |
| `INVOICE_LINK_SECRET` | a new random value |
| `CORS_ORIGINS` | the staging admin site, if you open one (see 4) |

Do not set `FIREBASE_SERVICE_ACCOUNT` or the live WhatsApp token on staging. WhatsApp stays in test mode
there (messages appear in App Catalog & Rules › WhatsApp messages and are not sent).

Test logins only work when **both** `APP_AUTH_DEV=true` and `APP_ENV=staging` are set. The live server
must never have either.

## 3. Staging data

Log in to the staging admin panel and add the real team as workers (company, weekly off, home location,
the Detailing tick). The service catalog, coupons and app rules are created on first start; adjust them in
App Catalog & Rules. Use team members' own phone numbers as customers, never real customers'.

## 4. Admin panel for staging

The live admin site on Vercel sends `/api` to the **live** server (`frontend/vercel.json`). For staging,
either run the admin panel locally (`npm --prefix frontend run dev` with the backend address changed in
`frontend/vite.config.ts`), or make a separate Vercel project whose `vercel.json` rewrites `/api` and
`/uploads` to the staging server. Don't change the live `vercel.json`.

## 5. App build for staging

In the app repository:

```
flutter build apk --release --dart-define=API_BASE_URL=https://shinestaff-staging.onrender.com/api/app/v1 --dart-define=DEV_LOGIN=true
```

Install it on the team's phones. Any mobile number works and the OTP is 123456. This build must never be
uploaded to the Play Store.

## 6. Dry run

Follow the "Soft-launch run" items in the launch checklist: book, confirm, on the way, start with a photo,
complete with UPI, invoice; then a late cancel, rain, a bigger car, customer not available, a monthly plan,
a phone booking, and a worker who can't come.
