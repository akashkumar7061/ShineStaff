// WhatsApp messages from the CleanCruisers number (contract section 10).
// Messages the business starts must use templates Meta has approved, so each
// message here is one template: its Meta name, its body with {{1}}, {{2}}…
// and, for the invoice, a PDF document header.
//
// docs/WHATSAPP_TEMPLATES.md (repo root) has the same texts to submit to
// Meta. If a text changes here, submit the new text there too.

export interface TemplateDef {
  meta: string;
  body: string;
  header?: 'document';
  /** Who it is for, shown in the admin messages list. */
  about: string;
}

export const TEMPLATES = {
  booking_confirmed: {
    meta: 'cc_booking_confirmed',
    about: 'Booking confirmed',
    body:
      '✅ *Booking confirmed*\n\n' +
      '🚗 {{1}} · {{2}}\n' +
      '📅 {{3}} · expert arrives at {{4}}\n' +
      '📍 {{5}}\n\n' +
      '💰 Estimated bill: *₹{{6}}*\n' +
      'Pay after the service, by cash or UPI.\n\n' +
      'Booking ID: {{7}}\n' +
      'Need to change something? Open the CleanCruisers app.',
  },
  time_offered: {
    meta: 'cc_time_offered',
    about: 'New time offered',
    body:
      '🕒 *New time offered*\n\n' +
      'For your CleanCruisers booking {{1}}, our team can come on {{2}} at {{3}}.\n\n' +
      'Please open the CleanCruisers app to accept it or pick another time.',
  },
  missed: {
    meta: 'cc_customer_not_available',
    about: 'Customer not available',
    body:
      '⚠️ *We could not reach you*\n\n' +
      'Our expert could not reach you or the car for your CleanCruisers booking {{1}}.\n' +
      '{{2}}\n\n' +
      'You can book a new time in the CleanCruisers app.',
  },
  booking_cancelled: {
    meta: 'cc_booking_cancelled',
    about: 'Cancelled by the team',
    body:
      '❌ *Booking cancelled*\n\n' +
      'Your CleanCruisers booking {{1}} was cancelled by our team: {{2}}.\n' +
      'Any CleanCredit used has been returned. Sorry for the trouble.',
  },
  invoice: {
    meta: 'cc_invoice',
    about: 'GST invoice after the service',
    header: 'document',
    body:
      '🎉 *Your car is ready!*\n' +
      'Thank you for choosing CleanCruisers.\n\n' +
      '🧾 GST invoice {{1}} · booking {{2}}\n' +
      'Amount: *₹{{3}}*\n\n' +
      '🎁 You earned *₹{{4}} CleanCredit* for your next wash.',
  },
  plan_ending: {
    meta: 'cc_plan_ending',
    about: 'Monthly plan ends in 3 days',
    body:
      '📆 *Your plan ends soon*\n\n' +
      'Your CleanCruisers {{1}} ends on {{2}} with {{3}} visit(s) left.\n' +
      'Renew in the CleanCruisers app to keep your price.',
  },
  team_message: {
    meta: 'cc_team_update',
    about: 'Message from the team',
    body:
      '💬 *Update on your booking {{1}}*\n\n' +
      '{{2}}\n\n' +
      '– Team CleanCruisers',
  },
  admin_alert: {
    meta: 'cc_admin_alert',
    about: 'Alert to the admin phone',
    body: 'CleanCruisers app: {{1}}. Open the App Inbox in ShineStaff.',
  },
} satisfies Record<string, TemplateDef>;

export type TemplateKey = keyof typeof TEMPLATES;

/** The text a template sends with these parameters. */
export const renderTemplate = (key: TemplateKey, params: string[]): string =>
  TEMPLATES[key].body.replace(/\{\{(\d+)\}\}/g, (_m, n) => params[Number(n) - 1] ?? '');

export const paramCount = (key: TemplateKey): number => new Set(TEMPLATES[key].body.match(/\{\{\d+\}\}/g) ?? []).size;
