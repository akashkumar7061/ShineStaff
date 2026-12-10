# CleanCruisers WhatsApp templates

Messages to customers come from the CleanCruisers WhatsApp number. WhatsApp only lets a business start a
conversation with a **template Meta has approved**, so each message below has to be submitted in
WhatsApp Manager (Meta Business Suite → WhatsApp Manager → Message templates) before it can reach customers.

The texts here must match `backend/src/app/whatsapp/templates.ts` exactly. If one changes, change both and
submit the new text.

For every template:

- **Category:** Utility (all of these are about a booking the customer made, not marketing)
- **Language:** English (`en`)
- **Name:** as below (lower case with underscores)
- **Variables:** `{{1}}`, `{{2}}`… Meta asks for a sample value for each; samples are given below.

Paste each body exactly as shown, with its line breaks. `*text*` is bold in WhatsApp. Meta does not allow a body that starts or ends with a variable; `backend/test/app/whatsapp.test.ts` checks that.

### `cc_booking_confirmed`: Booking confirmed

- **Header:** none
- **Sample values:** Exterior + Interior Wash · Hatchback Swift · Fri, 11 Dec · 8:30 AM · B-12, Pocket C, Janakpuri · 449 · CC-7K4Q2X9M

```
✅ *Booking confirmed*

🚗 {{1}} · {{2}}
📅 {{3}} · expert arrives at {{4}}
📍 {{5}}

💰 Estimated bill: *₹{{6}}*
Pay after the service, by cash or UPI.

Booking ID: {{7}}
Need to change something? Open the CleanCruisers app.
```

### `cc_time_offered`: New time offered

- **Header:** none
- **Sample values:** CC-7K4Q2X9M · Wed, 25 Nov · 11:00 AM

```
🕒 *New time offered*

For your CleanCruisers booking {{1}}, our team can come on {{2}} at {{3}}.

Please open the CleanCruisers app to accept it or pick another time.
```

### `cc_customer_not_available`: Customer not available

- **Header:** none
- **Sample values:** CC-7K4Q2X9M · There is no fee this time.

```
⚠️ *We could not reach you*

Our expert could not reach you or the car for your CleanCruisers booking {{1}}.
{{2}}

You can book a new time in the CleanCruisers app.
```

### `cc_booking_cancelled`: Cancelled by the team

- **Header:** none
- **Sample values:** CC-7K4Q2X9M · Water supply problem in the area

```
❌ *Booking cancelled*

Your CleanCruisers booking {{1}} was cancelled by our team: {{2}}.
Any CleanCredit used has been returned. Sorry for the trouble.
```

### `cc_invoice`: GST invoice after the service

- **Header:** **Document** (PDF)
- **Sample values:** CC/26-27/000001 · CC-7K4Q2X9M · 449 · 22

```
🎉 *Your car is ready!*
Thank you for choosing CleanCruisers.

🧾 GST invoice {{1}} · booking {{2}}
Amount: *₹{{3}}*

🎁 You earned *₹{{4}} CleanCredit* for your next wash.
```

### `cc_plan_ending`: Monthly plan ends in 3 days

- **Header:** none
- **Sample values:** Complete Care · Wed, 23 Dec · 1

```
📆 *Your plan ends soon*

Your CleanCruisers {{1}} ends on {{2}} with {{3}} visit(s) left.
Renew in the CleanCruisers app to keep your price.
```

### `cc_team_update`: Message from the team

- **Header:** none
- **Sample values:** CC-7K4Q2X9M · Our expert is running about 20 minutes late for your 9:00 AM wash. Sorry for the wait.

```
💬 *Update on your booking {{1}}*

{{2}}

– Team CleanCruisers
```

### `cc_admin_alert`: Alert to the admin phone

- **Header:** none
- **Sample values:** New app booking CC-7K4Q2X9M: 2026-11-24 9:00 AM

```
CleanCruisers app: {{1}}. Open the App Inbox in ShineStaff.
```

`cc_admin_alert` goes only to the admin alert phone set in ShineStaff → Company Settings.

## Switching sending on

1. In ShineStaff → WhatsApp & Engagement → settings, fill in the **CleanCruisers phone number ID** and
   **access token** (from Meta), and turn off test mode (`useMockApi`). Until then, messages are only logged
   and show as "Test mode" in App Catalog & Rules → WhatsApp messages.
2. On the server, set `PUBLIC_BASE_URL` (for example `https://shinestaff-backend.onrender.com`). The invoice
   message attaches the PDF by link, and WhatsApp must be able to open that link.
   Until then (test mode), App Catalog & Rules → WhatsApp messages has a **Send on WhatsApp** button for
   each message: it opens WhatsApp with the text ready, and the invoice goes as a PDF link.
3. Watch App Catalog & Rules → WhatsApp messages. A message that fails (for example "template not
   approved") retries up to 3 times and can be sent again from there.

## Invoice safety net

When a booking is completed and the customer hasn't got the invoice on WhatsApp (test mode: nobody sent it by hand yet; live: the message failed), the App Inbox shows an **Invoice not sent** card with a one-tap **Send invoice on WhatsApp** button. If it is still waiting 5 minutes after the service, the admins get an alert (sound, phone notification, WhatsApp), then every 15 minutes, at most 4 more times, until an hour after closing time. Messages sent by hand leave out emoji, because WhatsApp on a computer shows them as "�".
