// Ready texts the team sends to customers (parity spec G5). The admin edits
// them in App Catalog & Rules › Message templates, picks one in the Inbox or
// on the Day Board, can change the words, then sends. The message shows on
// the booking in the app and goes out on WhatsApp.
//
// Placeholders, filled from the booking: {name} {ref} {day} {time}.

export const TEMPLATE_KINDS = ['reject', 'decline', 'late', 'rain', 'general'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export interface MessageTemplate {
  id: string;
  kind: TemplateKind;
  label: string;
  text: string;
}

export const KIND_LABELS: Record<TemplateKind, string> = {
  reject: 'Turning down a booking',
  decline: 'Saying no to a change or cancel',
  late: 'Running late',
  rain: 'Rain',
  general: 'Any other update',
};

export const DEFAULT_TEMPLATES: MessageTemplate[] = [
  { id: 'reject-full', kind: 'reject', label: 'Fully booked', text: 'Sorry, we are fully booked at that time. Please pick another time in the app.' },
  { id: 'reject-area', kind: 'reject', label: 'Area not served', text: 'Sorry, we don’t serve this area yet.' },
  { id: 'reject-car', kind: 'reject', label: 'Car not serviced', text: 'Sorry, we can’t service this car type.' },
  { id: 'decline-keep', kind: 'decline', label: 'Booking stays as it is', text: 'Sorry, we can’t make that change. Your booking stays on {day} at {time}.' },
  { id: 'decline-call', kind: 'decline', label: 'Please call us', text: 'Sorry, we can’t do that from here. Please message us on WhatsApp and we will help.' },
  { id: 'late-20', kind: 'late', label: 'About 20 minutes late', text: 'Our expert is running about 20 minutes late for your {time} wash. Sorry for the wait.' },
  { id: 'late-45', kind: 'late', label: 'About 45 minutes late', text: 'Our expert is running about 45 minutes late for your {time} wash. Sorry for the wait.' },
  { id: 'rain', kind: 'rain', label: 'Rain expected', text: 'Rain expected on {day}. Is your car in covered parking? Then we can keep the wash.' },
  { id: 'general', kind: 'general', label: 'General update', text: 'Hi {name}, about your booking {ref}: ' },
];

export interface TemplateValues {
  name?: string;
  ref?: string;
  day?: string;
  time?: string;
}

/** Fills {name} {ref} {day} {time}; unknown or missing ones are left out cleanly. */
export const renderMessage = (text: string, v: TemplateValues): string =>
  text
    .replace(/\{(name|ref|day|time)\}/g, (_m, k: keyof TemplateValues) => (v[k] ?? '').trim())
    .replace(/Hi\s*,/g, 'Hi,')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

/** Checks an edited list from the admin screen. */
export const cleanTemplates = (raw: unknown): MessageTemplate[] => {
  if (!Array.isArray(raw)) throw new Error('Templates must be a list');
  if (raw.length > 40) throw new Error('At most 40 templates');
  const seen = new Set<string>();
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const kind = o.kind as TemplateKind;
    if (!TEMPLATE_KINDS.includes(kind)) throw new Error(`Template ${i + 1}: pick what it is for`);
    const label = typeof o.label === 'string' ? o.label.trim() : '';
    const text = typeof o.text === 'string' ? o.text.trim() : '';
    if (!label || label.length > 60) throw new Error(`Template ${i + 1}: a short name (up to 60 letters)`);
    if (!text || text.length > 300) throw new Error(`“${label}”: the message must be 1–300 letters`);
    let id = typeof o.id === 'string' && /^[a-z0-9-]{1,40}$/.test(o.id) ? o.id : `t-${i + 1}`;
    while (seen.has(id)) id = `${id}-x`;
    seen.add(id);
    return { id, kind, label, text };
  });
};
