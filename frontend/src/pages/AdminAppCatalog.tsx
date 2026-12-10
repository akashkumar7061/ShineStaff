// CleanCruisers app: what the app sells and its rules. Prices, durations,
// extras, plans, coupons, app settings, closed days and goodwill credit.
// The server checks every value; the app reloads prices after a change.

import React, { useEffect, useState } from 'react';
import api from '../utils/api';
import { Tags, Save, Plus, AlertTriangle, CheckCircle2, Trash2 } from 'lucide-react';
import { refreshTemplates, renderMessage } from '../components/MessageComposer';

const CARS = ['hatchback', 'sedan', 'suv', 'luxury'] as const;
type Tab = 'services' | 'plans' | 'coupons' | 'rules' | 'templates' | 'days' | 'goodwill' | 'messages';

const errMsg = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';
const input = 'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs';
const label = 'block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1';
const num = (v: string) => (v.trim() === '' ? NaN : Number(v));

const useNotice = () => {
  const [n, setN] = useState<{ ok: boolean; text: string } | null>(null);
  const view = n && (
    <div
      className={`flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-semibold ${
        n.ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/10 text-red-600'
      }`}
    >
      {n.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />} {n.text}
    </div>
  );
  return { ok: (text: string) => setN({ ok: true, text }), fail: (e: any) => setN({ ok: false, text: errMsg(e) }), view };
};

// ── Services ──────────────────────────────────────────────────────────────────

const ServiceRow: React.FC<{ s: any; onSaved: (m: string) => void; onError: (e: any) => void }> = ({ s, onSaved, onError }) => {
  const [d, setD] = useState(() => JSON.parse(JSON.stringify(s)));
  const [busy, setBusy] = useState(false);
  const setPer = (field: 'prices' | 'durationMinutes', car: string, v: string) => setD((x: any) => ({ ...x, [field]: { ...x[field], [car]: num(v) } }));
  const setExtra = (i: number, k: string, v: any) =>
    setD((x: any) => ({ ...x, extras: x.extras.map((e: any, j: number) => (j === i ? { ...e, [k]: v } : e)) }));

  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/app-admin/catalog/services/${s.serviceId}`, {
        name: d.name,
        active: d.active,
        prices: d.prices,
        durationMinutes: d.durationMinutes,
        materialCost: d.materialCost,
        extras: d.extras,
      });
      onSaved(`${d.name} saved. The app shows the new prices on its next refresh.`);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="glass-card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input className={`${input} max-w-xs font-semibold`} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        <span className="text-[10px] font-mono text-slate-400">{s.serviceId}</span>
        <span className="rounded-full bg-secondary/10 px-2 py-0.5 text-[10px] font-bold text-secondary">{s.category}</span>
        <label className="ml-auto flex items-center gap-1.5 text-xs font-semibold">
          <input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /> On sale
        </label>
        <button disabled={busy} onClick={save} className="btn-blue-gradient rounded-lg px-3 py-1.5 text-xs font-bold text-white flex items-center gap-1 disabled:opacity-50">
          <Save className="h-3.5 w-3.5" /> Save
        </button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {CARS.map((c) => (
          <div key={c}>
            <label className={label}>{c}: price ₹ | time (min)</label>
            <div className="flex gap-1">
              <input className={input} type="number" aria-label={`${c} price`} value={d.prices[c]} onChange={(e) => setPer('prices', c, e.target.value)} />
              <input className={input} type="number" aria-label={`${c} minutes`} value={d.durationMinutes[c]} onChange={(e) => setPer('durationMinutes', c, e.target.value)} />
            </div>
          </div>
        ))}
        <label className="block">
          <span className={label}>Material ₹ (internal)</span>
          <input className={input} type="number" value={d.materialCost} onChange={(e) => setD({ ...d, materialCost: num(e.target.value) })} />
        </label>
      </div>
      {d.extras.length > 0 && (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-slate-400 text-left">
              <th className="py-1">Extra</th>
              <th>₹</th>
              <th>Max qty</th>
              <th>Minutes</th>
              <th>Material ₹</th>
            </tr>
          </thead>
          <tbody>
            {d.extras.map((e: any, i: number) => (
              <tr key={e.id}>
                <td className="pr-2 py-1">
                  <input className={input} aria-label="Extra name" value={e.name} onChange={(ev) => setExtra(i, 'name', ev.target.value)} />
                </td>
                {(['price', 'maxQty', 'minutes', 'materialCost'] as const).map((k) => (
                  <td key={k} className="pr-2">
                    <input className={input} type="number" aria-label={`${e.name} ${k}`} value={e[k]} onChange={(ev) => setExtra(i, k, num(ev.target.value))} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

// ── Plans ─────────────────────────────────────────────────────────────────────

const PlanRow: React.FC<{ p: any; onSaved: (m: string) => void; onError: (e: any) => void }> = ({ p, onSaved, onError }) => {
  const [d, setD] = useState(() => ({ ...p, includesText: (p.includes ?? []).join('\n') }));
  const save = async () => {
    try {
      await api.put(`/app-admin/catalog/plans/${p.planId}`, {
        active: d.active,
        prices: d.prices,
        onlyInAreas: d.onlyInAreas,
        includes: d.includesText.split('\n'),
      });
      onSaved(`${p.name} saved.`);
    } catch (e) {
      onError(e);
    }
  };
  return (
    <div className="glass-card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold text-sm text-slate-800 dark:text-white">{p.name}</span>
        <span className="text-xs text-slate-400">
          {p.visits} visits in {p.days} days · {p.serviceId}
        </span>
        <label className="ml-auto flex items-center gap-1.5 text-xs font-semibold">
          <input type="checkbox" checked={d.onlyInAreas} onChange={(e) => setD({ ...d, onlyInAreas: e.target.checked })} /> Only in plan pincodes
        </label>
        <label className="flex items-center gap-1.5 text-xs font-semibold">
          <input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /> On sale
        </label>
        <button onClick={save} className="btn-blue-gradient rounded-lg px-3 py-1.5 text-xs font-bold text-white flex items-center gap-1">
          <Save className="h-3.5 w-3.5" /> Save
        </button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {CARS.map((c) => (
          <label key={c} className="block">
            <span className={label}>{c} ₹</span>
            <input className={input} type="number" value={d.prices[c]} onChange={(e) => setD({ ...d, prices: { ...d.prices, [c]: num(e.target.value) } })} />
          </label>
        ))}
      </div>
      <label className="block">
        <span className={label}>Included (one per line)</span>
        <textarea className={input} rows={3} value={d.includesText} onChange={(e) => setD({ ...d, includesText: e.target.value })} />
      </label>
    </div>
  );
};

// ── Coupons ───────────────────────────────────────────────────────────────────

const emptyCoupon = { code: '', title: '', flatOff: '', percentOff: '', minBill: '', firstBookingOnly: false, weekdaysOnly: false, endsOn: '', maxUses: '' };

const Coupons: React.FC<{ n: ReturnType<typeof useNotice> }> = ({ n }) => {
  const [list, setList] = useState<any[]>([]);
  const [f, setF] = useState<any>(emptyCoupon);
  const load = () => api.get('/app-admin/coupons').then((r) => setList(r.data.coupons));
  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    try {
      await api.post('/app-admin/coupons', {
        code: f.code,
        title: f.title,
        flatOff: f.flatOff ? Number(f.flatOff) : 0,
        percentOff: f.percentOff ? Number(f.percentOff) : 0,
        minBill: f.minBill ? Number(f.minBill) : 0,
        firstBookingOnly: f.firstBookingOnly,
        weekdaysOnly: f.weekdaysOnly,
        endsOn: f.endsOn || null,
        maxUses: f.maxUses ? Number(f.maxUses) : null,
      });
      n.ok(`Coupon ${f.code.toUpperCase()} created. It shows in the app's Offers.`);
      setF(emptyCoupon);
      load();
    } catch (e) {
      n.fail(e);
    }
  };

  const toggle = async (c: any) => {
    try {
      await api.put(`/app-admin/coupons/${c.code}`, { active: !c.active });
      n.ok(`${c.code} ${c.active ? 'paused' : 'turned on'}.`);
      load();
    } catch (e) {
      n.fail(e);
    }
  };

  return (
    <div className="space-y-4">
      <div className="glass-card overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
              <th className="px-4 py-3">Code</th>
              <th>Offer</th>
              <th>Rules</th>
              <th>Used</th>
              <th>Ends</th>
              <th></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((c) => (
              <tr key={c.code}>
                <td className="px-4 py-2.5 font-mono font-bold">{c.code}</td>
                <td>
                  {c.percentOff > 0 ? `${c.percentOff}% off` : `₹${c.flatOff} off`} · {c.title}
                </td>
                <td className="text-slate-500">
                  {[
                    c.minBill > 0 && `min ₹${c.minBill}`,
                    c.firstBookingOnly && 'first booking',
                    c.weekdaysOnly && 'Mon–Fri',
                    c.cars?.length && c.cars.join('/'),
                    c.categories?.length && c.categories.join('/'),
                    c.maxUses && `max ${c.maxUses} uses`,
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </td>
                <td>{c.uses}</td>
                <td>{c.endsOn || '—'}</td>
                <td className="pr-4 text-right">
                  <button onClick={() => toggle(c)} className={`text-xs font-bold ${c.active ? 'text-red-600' : 'text-secondary'}`}>
                    {c.active ? 'Pause' : 'Turn on'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="glass-card p-4 space-y-3">
        <div className="text-sm font-semibold text-slate-800 dark:text-white">New coupon</div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <label className="block">
            <span className={label}>Code</span>
            <input className={input} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />
          </label>
          <label className="block md:col-span-3">
            <span className={label}>Title (shown in the app)</span>
            <input className={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </label>
          {(['flatOff', 'percentOff', 'minBill', 'maxUses'] as const).map((k) => (
            <label key={k} className="block">
              <span className={label}>{{ flatOff: '₹ off', percentOff: '% off', minBill: 'Min bill ₹', maxUses: 'Max uses (all)' }[k]}</span>
              <input className={input} type="number" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            </label>
          ))}
          <label className="block">
            <span className={label}>Ends on</span>
            <input className={input} type="date" value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-semibold">
            <input type="checkbox" checked={f.firstBookingOnly} onChange={(e) => setF({ ...f, firstBookingOnly: e.target.checked })} /> First booking only
          </label>
          <label className="flex items-center gap-1.5 text-xs font-semibold">
            <input type="checkbox" checked={f.weekdaysOnly} onChange={(e) => setF({ ...f, weekdaysOnly: e.target.checked })} /> Monday–Friday only
          </label>
        </div>
        <p className="text-[11px] text-slate-500">Every discount still stops at the ₹60-per-job margin floor; the bill shows "Up to ₹… off" when it does.</p>
        <button onClick={create} className="btn-blue-gradient rounded-lg px-4 py-2 text-xs font-bold text-white flex items-center gap-1">
          <Plus className="h-3.5 w-3.5" /> Create coupon
        </button>
      </div>
    </div>
  );
};

// ── App rules ─────────────────────────────────────────────────────────────────

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromTime = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};

const TIME_FIELDS: Array<[string, string]> = [
  ['open', 'Opens'],
  ['close', 'Closes (work done by)'],
  ['firstArrival', 'First arrival'],
  ['lunchFrom', 'Lunch window from'],
  ['lunchTo', 'Lunch window to'],
];
const NUMBER_FIELDS: Array<[string, string]> = [
  ['slotStep', 'Start-time step (min)'],
  ['minLeadMinutes', 'Earliest start from now (min)'],
  ['bookingWindowDays', 'Days ahead bookable'],
  ['travelMinutes', 'Travel before each job (min)'],
  ['bufferMinutes', 'Buffer after each job (min)'],
  ['lunchMinutes', 'Lunch (min)'],
  ['maxLegKm', 'Far-leg warning (km)'],
  ['confirmWithinMinutes', 'Confirm within (working min)'],
  ['pendingLimit', 'Requests waiting per phone'],
  ['workerCostPerMinute', 'Worker cost ₹/min'],
  ['travelCostPerTrip', 'Travel cost ₹/trip'],
  ['marginFloor', 'Margin floor ₹/job'],
  ['gstRate', 'GST %'],
  ['cancelFreeHours', 'Free cancel until (h before)'],
  ['cancelFeeHours', 'Fee if cancelled within (h)'],
  ['cancelFee', 'Late cancel / no-show fee ₹'],
  ['cashbackPercent', 'Cashback %'],
  ['creditExpiryDays', 'Credit expires after (days)'],
  ['referralReward', 'Referral reward ₹ (each)'],
  ['referralMinBill', 'Referral min bill ₹'],
  ['rainCredit', 'Rain credit ₹'],
  ['sameBuildingOff', 'Same building, same day ₹ off'],
  ['secondCarOff', 'Second car ₹ off'],
  ['planMissExtensionDays', 'Plan extension on a miss (days)'],
  ['offerHours', 'Team offer open for (h)'],
  ['changeMinutes', 'Car-size change open for (min)'],
];
const TEXT_FIELDS: Array<[string, string]> = [
  ['supportWhatsApp', 'Support WhatsApp (91…)'],
  ['legalName', 'Legal name (invoice)'],
  ['gstin', 'GSTIN'],
  ['sacCode', 'SAC code'],
  ['invoiceAddress', 'Invoice address'],
  ['invoicePrefix', 'Invoice number prefix'],
  ['minAppVersion', 'Oldest app version allowed'],
];

const Rules: React.FC<{ n: ReturnType<typeof useNotice> }> = ({ n }) => {
  const [s, setS] = useState<any>(null);
  useEffect(() => {
    api.get('/app-admin/settings').then((r) => setS({ ...r.data.settings, prefixes: r.data.settings.coveredPincodePrefixes.join(', '), planPins: r.data.settings.planPincodes.join(', ') }));
  }, []);
  if (!s) return <div className="animate-shimmer h-40 rounded-2xl" />;

  const save = async () => {
    const body: any = {};
    for (const [k] of [...TIME_FIELDS, ...NUMBER_FIELDS]) body[k] = Number(s[k]);
    for (const [k] of TEXT_FIELDS) body[k] = s[k] ?? '';
    body.coveredPincodePrefixes = s.prefixes.split(',').map((x: string) => x.trim()).filter(Boolean);
    body.planPincodes = s.planPins.split(',').map((x: string) => x.trim()).filter(Boolean);
    try {
      await api.put('/app-admin/settings', body);
      n.ok('App rules saved. New bookings use them at once.');
    } catch (e) {
      n.fail(e);
    }
  };

  return (
    <div className="glass-card p-5 space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {TIME_FIELDS.map(([k, l]) => (
          <label key={k} className="block">
            <span className={label}>{l}</span>
            <input className={input} type="time" value={toTime(s[k])} onChange={(e) => setS({ ...s, [k]: fromTime(e.target.value) })} />
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {NUMBER_FIELDS.map(([k, l]) => (
          <label key={k} className="block">
            <span className={label}>{l}</span>
            <input
              className={input}
              type="number"
              step={k === 'workerCostPerMinute' ? '0.01' : '1'}
              value={k === 'workerCostPerMinute' ? Math.round(s[k] * 100) / 100 : s[k]}
              onChange={(e) => setS({ ...s, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block">
          <span className={label}>Areas we serve (pincodes or starts, comma separated)</span>
          <input className={input} value={s.prefixes} onChange={(e) => setS({ ...s, prefixes: e.target.value })} />
        </label>
        <label className="block">
          <span className={label}>Bucket-plan pincodes</span>
          <input className={input} value={s.planPins} onChange={(e) => setS({ ...s, planPins: e.target.value })} />
        </label>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {TEXT_FIELDS.map(([k, l]) => (
          <label key={k} className="block">
            <span className={label}>{l}</span>
            <input className={input} value={s[k] ?? ''} onChange={(e) => setS({ ...s, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <button onClick={save} className="btn-blue-gradient rounded-lg px-4 py-2 text-xs font-bold text-white flex items-center gap-1">
        <Save className="h-3.5 w-3.5" /> Save rules
      </button>
    </div>
  );
};

// ── Message templates (G5) ────────────────────────────────────────────────────

const KINDS: Array<[string, string]> = [
  ['reject', 'Turning down a booking'],
  ['decline', 'Saying no to a change or cancel'],
  ['late', 'Running late'],
  ['rain', 'Rain'],
  ['general', 'Any other update'],
];

const SAMPLE = { name: 'Rahul', ref: 'CC-7K4Q2X9M', day: 'Tue, 24 Nov', time: '9:00 AM' };

const Templates: React.FC<{ n: ReturnType<typeof useNotice> }> = ({ n }) => {
  const [list, setList] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/app-admin/settings').then((r) => setList(r.data.settings.messageTemplates ?? [])).catch(n.fail);
  }, []);
  if (!list) return <div className="animate-shimmer h-40 rounded-2xl" />;

  const change = (i: number, k: string, v: string) => setList(list.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.put('/app-admin/settings', { messageTemplates: list });
      setList(r.data.settings.messageTemplates);
      refreshTemplates();
      n.ok('Message templates saved. The Inbox and the Day Board use them at once.');
    } catch (e) {
      n.fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="glass-card p-4 text-xs text-slate-500 space-y-1">
        <p>
          Ready messages the team picks in the App Inbox and on the Day Board, then can change before sending. Each message shows on the
          customer’s booking in the app and goes on WhatsApp.
        </p>
        <p>
          Filled in from the booking: <code className="font-mono">{'{name}'}</code> customer’s name, <code className="font-mono">{'{ref}'}</code>{' '}
          booking ID, <code className="font-mono">{'{day}'}</code> e.g. Tue, 24 Nov, <code className="font-mono">{'{time}'}</code> e.g. 9:00 AM.
          The rain message is the first one under Rain.
        </p>
      </div>
      {KINDS.map(([kind, title]) => {
        const rows = list.map((t, i) => ({ t, i })).filter((x) => x.t.kind === kind);
        return (
          <div key={kind} className="glass-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-800 dark:text-white">{title}</h3>
              <button
                type="button"
                onClick={() => setList([...list, { id: '', kind, label: '', text: '' }])}
                className="ml-auto text-xs font-semibold text-secondary flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
            {rows.length === 0 && <div className="text-xs text-slate-400">None yet.</div>}
            {rows.map(({ t, i }) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[180px_1fr_auto] items-start border-t border-slate-100 dark:border-slate-800 pt-3">
                <label className="block">
                  <span className={label}>Name (team only)</span>
                  <input className={input} value={t.label} maxLength={60} onChange={(e) => change(i, 'label', e.target.value)} />
                </label>
                <label className="block min-w-0">
                  <span className={label}>Message</span>
                  <textarea className={input} rows={2} maxLength={300} value={t.text} onChange={(e) => change(i, 'text', e.target.value)} />
                  <span className="block text-[10px] text-slate-400 mt-1">Customer sees: “{renderMessage(t.text, SAMPLE)}”</span>
                </label>
                <button
                  type="button"
                  aria-label={`Delete ${t.label || 'this message'}`}
                  onClick={() => setList(list.filter((_, j) => j !== i))}
                  className="mt-5 rounded-lg p-2 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        );
      })}
      <button disabled={busy} onClick={save} className="btn-blue-gradient rounded-lg px-4 py-2 text-xs font-bold text-white flex items-center gap-1 disabled:opacity-50">
        <Save className="h-3.5 w-3.5" /> Save message templates
      </button>
    </div>
  );
};

// ── Closed days and goodwill ──────────────────────────────────────────────────

const Days: React.FC<{ n: ReturnType<typeof useNotice> }> = ({ n }) => {
  const [days, setDays] = useState<any[]>([]);
  const [f, setF] = useState({ date: '', reason: '' });
  useEffect(() => {
    api.get('/app-admin/closed-days').then((r) => setDays(r.data.days));
  }, []);
  const close = async () => {
    try {
      setDays((await api.post('/app-admin/closed-days', f)).data.days);
      n.ok(`${f.date} closed. The app shows "${f.reason}" for that day.`);
      setF({ date: '', reason: '' });
    } catch (e) {
      n.fail(e);
    }
  };
  const reopen = async (d: string) => {
    try {
      setDays((await api.delete(`/app-admin/closed-days/${d}`)).data.days);
      n.ok(`${d} open again.`);
    } catch (e) {
      n.fail(e);
    }
  };
  return (
    <div className="glass-card p-5 space-y-4">
      <p className="text-xs text-slate-500">No new app bookings on these days. Bookings already made stay; move them from the Inbox if needed.</p>
      {days.map((d) => (
        <div key={d.date} className="flex items-center gap-3 text-xs">
          <span className="font-semibold w-28">{d.date}</span>
          <span className="text-slate-500">{d.reason}</span>
          <button onClick={() => reopen(d.date)} className="ml-auto font-bold text-secondary">
            Open again
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className={label}>Day</span>
          <input className={input} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </label>
        <label className="block flex-1 min-w-[200px]">
          <span className={label}>Reason (customers see it)</span>
          <input className={input} value={f.reason} placeholder="Closed for Diwali" onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </label>
        <button disabled={!f.date || !f.reason.trim()} onClick={close} className="btn-blue-gradient rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
          Close day
        </button>
      </div>
    </div>
  );
};

const Goodwill: React.FC<{ n: ReturnType<typeof useNotice> }> = ({ n }) => {
  const [f, setF] = useState({ phone: '', amount: '', reason: '' });
  const give = async () => {
    try {
      await api.post('/app-admin/goodwill', { phone: f.phone, amount: Number(f.amount), reason: f.reason });
      n.ok(`₹${f.amount} CleanCredit added for ${f.phone}.`);
      setF({ phone: '', amount: '', reason: '' });
    } catch (e) {
      n.fail(e);
    }
  };
  return (
    <div className="glass-card p-5 space-y-3 max-w-lg">
      <p className="text-xs text-slate-500">Adds CleanCredit to a customer’s wallet (for example after a late arrival). It shows in the app with your reason.</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>Mobile</span>
          <input className={input} value={f.phone} maxLength={10} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '') })} />
        </label>
        <label className="block">
          <span className={label}>Amount ₹</span>
          <input className={input} type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </label>
        <label className="block col-span-2">
          <span className={label}>Reason (customer sees it)</span>
          <input className={input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </label>
      </div>
      <button disabled={f.phone.length !== 10 || !f.amount || !f.reason.trim()} onClick={give} className="btn-blue-gradient rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
        Add credit
      </button>
    </div>
  );
};

// ── WhatsApp messages ─────────────────────────────────────────────────────────

const STATUS_STYLE: Record<string, string> = {
  sent: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  failed: 'bg-rose-500/15 text-rose-600',
  queued: 'bg-slate-500/15 text-slate-500',
  sending: 'bg-blue-500/15 text-blue-600',
};

const Messages: React.FC<{ n: ReturnType<typeof useNotice> }> = ({ n }) => {
  const [data, setData] = useState<{ testMode: boolean; messages: any[] } | null>(null);
  const [filter, setFilter] = useState('');
  const load = () =>
    api
      .get(`/app-admin/messages${filter ? `?status=${filter}` : ''}`)
      .then((r) => setData(r.data))
      .catch(n.fail);
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [filter]);

  const retry = async (id: string) => {
    try {
      const r = await api.post(`/app-admin/messages/${id}/retry`);
      if (r.data.status === 'sent') n.ok('Message sent.');
      else n.fail({ response: { data: { message: r.data.error || 'Still failing.' } } });
      load();
    } catch (e) {
      n.fail(e);
    }
  };

  if (!data) return <div className="animate-shimmer h-40 rounded-2xl" />;
  return (
    <div className="space-y-4">
      {data.testMode && (
        <div className="rounded-xl bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-700 dark:text-amber-300">
          WhatsApp is in test mode: messages are logged here but not delivered. Use "Send on WhatsApp" to send one from your own WhatsApp (the invoice goes as a link). To send them for real, add the CleanCruisers
          number and token in WhatsApp & Engagement settings, turn test mode off, and get the templates approved by Meta
          (docs/WHATSAPP_TEMPLATES.md).
        </div>
      )}
      <div className="flex gap-1 text-xs">
        {[
          ['', 'All'],
          ['failed', 'Failed'],
          ['queued', 'Waiting'],
          ['sent', 'Sent'],
        ].map(([k, l]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`rounded-full px-3 py-1 font-semibold ${filter === k ? 'bg-secondary text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="glass-card overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
              <th className="px-4 py-3">When</th>
              <th>To</th>
              <th>Message</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.messages.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  No messages yet.
                </td>
              </tr>
            )}
            {data.messages.map((m) => (
              <tr key={m.id} className="align-top">
                <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">
                  {new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </td>
                <td className="whitespace-nowrap pr-3">
                  {m.phone}
                  {m.ref && <div className="font-mono text-[10px] text-slate-400">{m.ref}</div>}
                </td>
                <td className="pr-3 py-2.5 max-w-md">
                  <div className="font-semibold text-slate-700 dark:text-slate-200">{m.about}</div>
                  <div className="text-slate-500 whitespace-pre-line">{m.text}</div>
                  {m.error && <div className="mt-1 text-rose-600">{m.error}</div>}
                </td>
                <td className="whitespace-nowrap pr-3">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[m.status] ?? ''}`}>
                    {m.status === 'sent' && m.mock ? 'test mode' : m.status}
                  </span>
                  {m.attempts > 1 && <div className="text-[10px] text-slate-400 mt-1">{m.attempts} tries</div>}
                </td>
                <td className="pr-4 text-right">
                  {m.handText && m.template !== 'admin_alert' && (
                    <a
                      href={`https://wa.me/91${m.phone}?text=${encodeURIComponent(m.handText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        // Sending the invoice by hand takes it off the App Inbox.
                        if (m.template === 'invoice' && m.ref) api.post(`/app-admin/bookings/${m.ref}/invoice-sent`).catch(() => {});
                      }}
                      className="block whitespace-nowrap font-bold text-emerald-600"
                    >
                      Send on WhatsApp
                    </a>
                  )}
                  {m.status === 'failed' && (
                    <button onClick={() => retry(m.id)} className="font-bold text-secondary">
                      Send again
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ── Page ──────────────────────────────────────────────────────────────────────

const TABS: Array<[Tab, string]> = [
  ['services', 'Services & prices'],
  ['plans', 'Monthly plans'],
  ['coupons', 'Coupons'],
  ['rules', 'App rules'],
  ['templates', 'Message templates'],
  ['days', 'Closed days'],
  ['goodwill', 'Goodwill credit'],
  ['messages', 'WhatsApp messages'],
];

const AdminAppCatalog: React.FC = () => {
  const [tab, setTab] = useState<Tab>('services');
  const [catalog, setCatalog] = useState<{ services: any[]; plans: any[] } | null>(null);
  const n = useNotice();

  const load = () => api.get('/app-admin/catalog').then((r) => setCatalog(r.data)).catch(n.fail);
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-800 dark:text-white flex items-center gap-2">
          <Tags className="h-5 w-5 text-secondary" /> App Catalog & Rules
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">What the CleanCruisers app sells, at what price, and its booking rules. Material costs are internal and never shown to customers.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 pb-px">
        {TABS.map(([k, l]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-t-lg px-3 py-2 text-xs font-semibold border-b-2 ${tab === k ? 'border-secondary text-secondary' : 'border-transparent text-slate-400 hover:text-slate-600'}`}
          >
            {l}
          </button>
        ))}
      </div>
      {n.view}
      {tab === 'services' &&
        (catalog ? catalog.services.map((s) => <ServiceRow key={s.serviceId} s={s} onSaved={(m) => (n.ok(m), load())} onError={n.fail} />) : <div className="animate-shimmer h-40 rounded-2xl" />)}
      {tab === 'plans' && catalog && catalog.plans.map((p) => <PlanRow key={p.planId} p={p} onSaved={(m) => (n.ok(m), load())} onError={n.fail} />)}
      {tab === 'coupons' && <Coupons n={n} />}
      {tab === 'rules' && <Rules n={n} />}
      {tab === 'templates' && <Templates n={n} />}
      {tab === 'days' && <Days n={n} />}
      {tab === 'goodwill' && <Goodwill n={n} />}
      {tab === 'messages' && <Messages n={n} />}
    </div>
  );
};

export default AdminAppCatalog;
