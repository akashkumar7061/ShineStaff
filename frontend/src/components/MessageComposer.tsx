// Pick a ready message (App Catalog & Rules › Message templates), change
// the words if needed, and send (parity spec G5). Used by the App Inbox and
// the App Day Board. Placeholders {name} {ref} {day} {time} are filled from
// the booking before the admin sees the text.

import React, { useEffect, useState } from 'react';
import api from '../utils/api';

export type TemplateKind = 'reject' | 'decline' | 'late' | 'rain' | 'general';

export interface MessageTemplate {
  id: string;
  kind: TemplateKind;
  label: string;
  text: string;
}

export interface TemplateValues {
  name?: string;
  ref?: string;
  day?: string;
  time?: string;
}

/** Same filling rule as the server (backend/src/app/messageTemplates.ts). */
export const renderMessage = (text: string, v: TemplateValues): string =>
  text
    .replace(/\{(name|ref|day|time)\}/g, (_m, k: keyof TemplateValues) => (v[k] ?? '').trim())
    .replace(/Hi\s*,/g, 'Hi,')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

let cache: Promise<MessageTemplate[]> | null = null;

/** The saved templates (fetched once per page load; call refreshTemplates after editing them). */
export const loadTemplates = (): Promise<MessageTemplate[]> => {
  if (!cache) {
    cache = api
      .get('/app-admin/settings')
      .then((r) => (r.data?.settings?.messageTemplates ?? []) as MessageTemplate[])
      .catch(() => {
        cache = null;
        return [];
      });
  }
  return cache;
};

export const refreshTemplates = () => {
  cache = null;
};

/** "2026-11-24", "09:00" → "Tue, 24 Nov", "9:00 AM" (as the server writes them). */
export const valuesFor = (b: { ref?: string; name?: string; date?: string; start?: string | number }): TemplateValues => {
  let time = '';
  if (b.start !== undefined) {
    const m = typeof b.start === 'number' ? b.start : Number(b.start.slice(0, 2)) * 60 + Number(b.start.slice(3, 5));
    const h = Math.floor(m / 60);
    time = `${h % 12 === 0 ? 12 : h % 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }
  const day = b.date
    ? new Date(`${b.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/^(\w+) /, '$1, ')
    : '';
  return { name: b.name, ref: b.ref, day, time };
};

const errMsg = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';

interface Props {
  kinds: TemplateKind[];
  values: TemplateValues;
  /** Sends the final text; throws to show an error. */
  send: (text: string) => Promise<unknown>;
  sendLabel?: string;
  /** Red send button for actions that close the booking. */
  danger?: boolean;
  note?: string;
  onDone: (text: string) => void;
  onCancel: () => void;
}

const MessageComposer: React.FC<Props> = ({ kinds, values, send, sendLabel = 'Send', danger = false, note, onDone, onCancel }) => {
  const [templates, setTemplates] = useState<MessageTemplate[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    loadTemplates().then((all) => {
      const mine = all.filter((t) => kinds.includes(t.kind));
      setTemplates(mine);
      if (mine[0]) setText(renderMessage(mine[0].text, values));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await send(text.trim());
      onDone(text.trim());
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2" role="group" aria-label="Message to the customer">
      {templates === null ? (
        <div className="text-xs text-slate-400">Loading ready messages…</div>
      ) : templates.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setText(renderMessage(t.text, values))}
              className="rounded-full border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-secondary hover:text-secondary"
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="text-xs text-slate-400">No ready messages for this yet: add some in App Catalog & Rules › Message templates.</div>
      )}
      <label className="block">
        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">The customer sees</span>
        <textarea
          rows={3}
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] text-slate-400">{note ?? 'Shows on the booking in the app and goes on WhatsApp.'} {text.length}/300</span>
        {error && <span className="text-xs font-semibold text-red-600">{error}</span>}
        <button type="button" disabled={busy} onClick={onCancel} className="ml-auto rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !text.trim()}
          onClick={submit}
          className={`rounded-lg ${danger ? 'bg-red-600' : 'bg-secondary'} px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50`}
        >
          {sendLabel}
        </button>
      </div>
    </div>
  );
};

export default MessageComposer;
