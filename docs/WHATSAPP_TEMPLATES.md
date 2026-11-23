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

| Name | Header | Body | Sample values |
|---|---|---|---|
| `cc_booking_confirmed` | none | Your CleanCruisers booking {{1}} is confirmed for {{2}}. Our expert arrives at {{3}}. Estimated bill ₹{{4}}, to pay after the service (cash or UPI). | CC-7K4Q2X9M · Tue, 24 Nov · 9:00 AM · 449 |
| `cc_time_offered` | none | About your CleanCruisers booking {{1}}: our team has offered a new time, {{2}} at {{3}}. Please open the CleanCruisers app to accept it or pick another time. | CC-7K4Q2X9M · Wed, 25 Nov · 11:00 AM |
| `cc_customer_not_available` | none | Our expert could not reach you or the car for your CleanCruisers booking {{1}}. {{2}} | CC-7K4Q2X9M · There is no fee this time. |
| `cc_booking_cancelled` | none | Your CleanCruisers booking {{1}} was cancelled by our team: {{2}}. Any CleanCredit used has been returned. | CC-7K4Q2X9M · Water supply problem in the area |
| `cc_invoice` | **Document** (PDF) | Thank you for choosing CleanCruisers! Your GST invoice {{1}} for booking {{2}} is attached. Amount ₹{{3}}. You earned ₹{{4}} CleanCredit for your next wash. | CC/26-27/000001 · CC-7K4Q2X9M · 449 · 22 |
| `cc_plan_ending` | none | Your CleanCruisers {{1}} ends on {{2}} with {{3}} visit(s) left. Renew in the CleanCruisers app to keep your price. | Complete Care · Wed, 23 Dec · 1 |
| `cc_team_update` | none | Update on your CleanCruisers booking {{1}}: {{2}} | CC-7K4Q2X9M · Our expert is running about 20 minutes late for your 9:00 AM wash. Sorry for the wait. |
| `cc_admin_alert` | none | CleanCruisers app: {{1}}. Open the App Inbox in ShineStaff. | New app booking CC-7K4Q2X9M: 2026-11-24 9:00 AM |

`cc_admin_alert` goes only to the admin alert phone set in ShineStaff → Company Settings.

## Switching sending on

1. In ShineStaff → WhatsApp & Engagement → settings, fill in the **CleanCruisers phone number ID** and
   **access token** (from Meta), and turn off test mode (`useMockApi`). Until then, messages are only logged
   and show as "Test mode" in App Catalog & Rules → WhatsApp messages.
2. On the server, set `PUBLIC_BASE_URL` (for example `https://shinestaff-backend.onrender.com`). The invoice
   message attaches the PDF by link, and WhatsApp must be able to open that link.
3. Watch App Catalog & Rules → WhatsApp messages. A message that fails (for example "template not
   approved") retries up to 3 times and can be sent again from there.
