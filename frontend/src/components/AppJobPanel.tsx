// Customer-app booking details and actions inside the worker's job sheet
// (parity spec H8, H9, H11). Workers can't reject or cancel app bookings;
// instead they mark On the way, Customer not available (photo needed) or
// Car is a different size (the customer accepts the new price in the app).

import React, { useState } from 'react';
import api from '../utils/api';
import { Car, Navigation, UserX, Ruler, AlertTriangle, Clock } from 'lucide-react';

const SIZES = ['hatchback', 'sedan', 'suv', 'luxury'] as const;

const errMsg = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';

interface Props {
  job: any;
  /** Opens the camera for the "customer not available" photo. */
  onTakeMissedPhoto: () => void;
  onChanged: (job?: any) => void;
}

const AppJobPanel: React.FC<Props> = ({ job, onTakeMissedPhoto, onChanged }) => {
  const a = job.app;
  const [busy, setBusy] = useState(false);
  const [sizeOpen, setSizeOpen] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  if (!a) return null;

  const beforeWork = ['pending', 'accepted', 'on_the_way'].includes(job.status);
  const change = a.pendingChange;
  const extras = a.bill?.items?.filter((i: any) => i.kind === 'extra') ?? [];

  const post = async (path: string, body: object, ok: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await api.post(`/app-worker/jobs/${job._id}/${path}`, body);
      setNotice({ ok: true, text: r.data?.message || ok });
      onChanged(r.data?.job);
    } catch (e) {
      setNotice({ ok: false, text: errMsg(e) });
    } finally {
      setBusy(false);
      setSizeOpen(false);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3 text-left">
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-emerald-600 text-white px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wider">App booking</span>
        <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">{a.ref}</span>
      </div>

      <div className="space-y-1 text-xs text-slate-700 dark:text-slate-200">
        <div className="flex items-center gap-1.5 font-bold">
          <Car className="h-3.5 w-3.5" /> {a.carModel || 'Car'} · {a.carType}
        </div>
        {extras.length > 0 && (
          <div>
            Extras: {extras.map((e: any) => `${e.name}${e.qty > 1 ? ` ×${e.qty}` : ''}`).join(', ')}
          </div>
        )}
        {a.notes && <div>Customer note: “{a.notes}”</div>}
        {a.address?.parking && <div>Parking: {a.address.parking}</div>}
        {a.recipient && (
          <div>
            At the car: {a.recipient.name} ·{' '}
            <a href={`tel:${a.recipient.phone}`} className="text-secondary font-bold">
              {a.recipient.phone}
            </a>
          </div>
        )}
        <div className="text-[11px] text-slate-500">Pay after the service, cash or UPI. No extra work can be added on site.</div>
      </div>

      {change && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] font-bold text-amber-700 dark:text-amber-300">
          <Clock className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>
            Waiting for the customer to accept {change.to} size (₹{change.newBill?.total}) in the app. Don’t start until they accept.
          </span>
        </div>
      )}

      {job.status === 'missed' && (
        <div className="rounded-xl bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-600">Marked: customer not available.</div>
      )}

      {notice && (
        <div
          className={`flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] font-bold ${
            notice.ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-600'
          }`}
        >
          {!notice.ok && <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />} {notice.text}
        </div>
      )}

      {beforeWork && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {job.status !== 'on_the_way' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => post('on-the-way', {}, 'Customer told: expert on the way.')}
              className="py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-95"
            >
              <Navigation className="h-3.5 w-3.5" /> I’m on the way
            </button>
          )}
          <button
            type="button"
            disabled={busy || !!change}
            onClick={() => setSizeOpen((v) => !v)}
            className="py-2.5 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-95"
          >
            <Ruler className="h-3.5 w-3.5" /> Car is a different size
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onTakeMissedPhoto}
            className="py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/20 text-rose-600 border border-rose-200/60 dark:border-rose-900/40 text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-95"
          >
            <UserX className="h-3.5 w-3.5" /> Customer not available
          </button>
        </div>
      )}

      {sizeOpen && (
        <div className="space-y-2">
          <div className="text-[11px] font-bold text-slate-500">Which size is the car? The customer will see the new price and must accept it.</div>
          <div className="flex flex-wrap gap-2">
            {SIZES.filter((s) => s !== a.carType).map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy}
                onClick={() => post('car-size', { to: s }, 'Sent to the customer.')}
                className="px-3 py-2 rounded-xl border border-amber-500/40 text-xs font-bold text-amber-700 dark:text-amber-300 capitalize active:scale-95"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {beforeWork && (
        <div className="text-[10px] text-slate-500">Can’t do this booking? Call the office. App bookings can’t be cancelled from here.</div>
      )}
    </div>
  );
};

export default AppJobPanel;
