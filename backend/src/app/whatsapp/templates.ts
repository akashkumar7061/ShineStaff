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
      'Your CleanCruisers booking {{1}} is confirmed for {{2}}. Our expert arrives at {{3}}. ' +
      'Estimated bill ₹{{4}}, to pay after the service (cash or UPI).',
  },
  time_offered: {
    meta: 'cc_time_offered',
    about: 'New time offered',
    body:
      'About your CleanCruisers booking {{1}}: our team has offered a new time, {{2}} at {{3}}. ' +
      'Please open the CleanCruisers app to accept it or pick another time.',
  },
  missed: {
    meta: 'cc_customer_not_available',
    about: 'Customer not available',
    body: 'Our expert could not reach you or the car for your CleanCruisers booking {{1}}. {{2}}',
  },
  booking_cancelled: {
    meta: 'cc_booking_cancelled',
    about: 'Cancelled by the team',
    body: 'Your CleanCruisers booking {{1}} was cancelled by our team: {{2}}. Any CleanCredit used has been returned.',
  },
  invoice: {
    meta: 'cc_invoice',
    about: 'GST invoice after the service',
    header: 'document',
    body:
      'Thank you for choosing CleanCruisers! Your GST invoice {{1}} for booking {{2}} is attached. ' +
      'Amount ₹{{3}}. You earned ₹{{4}} CleanCredit for your next wash.',
  },
  plan_ending: {
    meta: 'cc_plan_ending',
    about: 'Monthly plan ends in 3 days',
    body: 'Your CleanCruisers {{1}} ends on {{2}} with {{3}} visit(s) left. Renew in the CleanCruisers app to keep your price.',
  },
  team_message: {
    meta: 'cc_team_update',
    about: 'Message from the team',
    body: 'Update on your CleanCruisers booking {{1}}: {{2}}',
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
