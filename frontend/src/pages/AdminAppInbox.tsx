// CleanCruisers app: one Inbox for everything that needs a decision
// (parity spec G1–G3). Each card has one main button; the server checks
// capacity, prices and fees.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import MessageComposer, { valuesFor } from '../components/MessageComposer';
import api from '../utils/api';
import {
  Inbox,
  RefreshCw,
  Phone,
  MapPin,
  Car,
  Clock,
  CheckCircle2,
  XCircle,
  CalendarClock,
  UserCog,
  UserX,
  MessageSquare,
  PhoneCall,
  X,
  AlertTriangle,
} from 'lucide-react';

type Kind = 'newRequest' | 'customerRequest' | 'reassign' | 'needsNewTime' | 'carSizeWaiting' | 'invoiceNotSent';

interface Slot {
  date: string;
  start: string;
  end: string;
  label: string;
  open?: boolean;
}

interface WorkerOption {
  workerId: string;
  name: string;
  fits: boolean;
  jobsThatDay: number;
  km: number | null;
  /** Driving distance (Google Maps key set) or a straight line. */
  road: boolean;
  from: 'previousJob' | 'home' | null;
  overLimit: boolean;
}

const KIND_LABEL: Record<Kind, string> = {
  newRequest: 'New booking',
  customerRequest: 'Customer request',
  reassign: 'Needs a new worker',
  needsNewTime: 'Needs a new time',
  carSizeWaiting: 'Car size: no answer',
  invoiceNotSent: 'Invoice not sent',
};

const errMsg = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';

const dayLabel = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

const rupees = (n: number) => `₹${(n ?? 0).toLocaleString('en-IN')}`;

const waitTone = (b: any) => {
  if (b.overdue) return 'bg-red-500/15 text-red-600 dark:text-red-400';
  if (b.waitingMinutes < 30) return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400';
  return 'bg-amber-500/15 text-amber-600 dark:text-amber-400';
};

const waitText = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

/** The customer's message, for the admin to send by hand while WhatsApp sending is in test mode. */
interface WhatsAppDraft {
  phone: string;
  text: string;
}
type Done = (msg: string, wa?: WhatsAppDraft | null) => void;

const waLink = (w: WhatsAppDraft) => `https://wa.me/${w.phone}?text=${encodeURIComponent(w.text)}`;

/** Opens the chat with the message typed, always in the same tab. False if the browser blocked it. */
const openWhatsApp = (w: WhatsAppDraft): boolean => Boolean(window.open(waLink(w), 'cc-whatsapp'));

// ── Invoice still to send ─────────────────────────────────────────────────────

/** A finished booking whose invoice the customer hasn't got: one tap sends it from the admin's WhatsApp. */
const InvoiceCard: React.FC<{ b: any; whatsapp: WhatsAppDraft | null; onDone: Done }> = ({ b, whatsapp, onDone }) => {
  const [error, setError] = useState('');
  const send = async () => {
    setError('');
    try {
      await api.post(`/app-admin/bookings/${b.ref}/invoice-sent`);
      onDone(`Invoice for ${b.ref} marked as sent.`);
    } catch (e) {
      setError(errMsg(e));
    }
  };
  return (
    <div className="glass-card p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider">
          {KIND_LABEL.invoiceNotSent}
        </span>
        <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">{b.ref}</span>
        <span
          className={`ml-auto rounded-full px-3 py-0.5 text-[10px] font-bold flex items-center gap-1 ${
            b.waitingMinutes >= 5 ? 'bg-red-500/15 text-red-600 dark:text-red-400' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          }`}
        >
          <Clock className="h-3 w-3" /> service done {waitText(b.waitingMinutes)} ago
        </span>
      </div>
      <div className="text-xs text-slate-600 dark:text-slate-300">
        <span className="font-semibold text-slate-800 dark:text-slate-100 text-sm">{b.customerName || 'Customer'}</span> · {b.phone} ·{' '}
        {b.service.name} · <b>{rupees(b.bill.total)}</b>
      </div>
      <p className="text-xs text-slate-500">
        The service is done but the customer hasn’t got the invoice on WhatsApp yet. Send it now: WhatsApp opens with the message and the
        invoice link ready, tap Send there.
      </p>
      {error && <div className="text-xs font-semibold text-red-600">{error}</div>}
      {whatsapp ? (
        <a
          href={waLink(whatsapp)}
          target="cc-whatsapp"
          rel="noreferrer"
          onClick={send}
          className="inline-flex btn-blue-gradient rounded-xl px-5 py-2.5 text-xs font-bold text-white items-center gap-2"
        >
          <MessageSquare className="h-4 w-4" /> Send invoice on WhatsApp
        </a>
      ) : (
        <button onClick={send} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold">
          Mark as sent
        </button>
      )}
    </div>
  );
};

// ── One card ──────────────────────────────────────────────────────────────────

const Card: React.FC<{ kind: Kind; b: any; onDone: Done }> = ({ kind, b, onDone }) => {
  const [workers, setWorkers] = useState<WorkerOption[] | null>(null);
  const [showWorkers, setShowWorkers] = useState(false);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  // Which message box is open: turn down, decline a request, or a free message.
  const [composer, setComposer] = useState<null | 'reject' | 'decline' | 'message'>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The message a composer's send got back, handed on when it is done.
  const draft = useRef<WhatsAppDraft | null>(null);

  const needsWorker = kind === 'newRequest' || kind === 'reassign';

  useEffect(() => {
    if (!needsWorker) return;
    api
      .get(`/app-admin/bookings/${b.ref}/workers`)
      .then((r) => setWorkers(r.data.workers))
      .catch(() => setWorkers([]));
  }, [b.ref, needsWorker]);

  const act = async (fn: () => Promise<any>, done: string) => {
    setBusy(true);
    setError('');
    try {
      const r = await fn();
      onDone(done, r?.data?.whatsapp);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const loadSlots = async () => {
    setError('');
    try {
      const r = await api.get(`/app-admin/bookings/${b.ref}/free-slots`);
      setSlots(r.data.slots);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const confirmWith = (w?: WorkerOption) =>
    act(
      () => api.post(`/app-admin/bookings/${b.ref}/confirm`, w ? { workerId: w.workerId } : {}),
      `${b.ref} confirmed${w ? ` with ${w.name}` : ''}.`
    );

  const offer = (s: Slot) =>
    act(
      () => api.post(`/app-admin/bookings/${b.ref}/offer-time`, { slot: { date: s.date, start: s.start }, reason: 'noWorker' }),
      `Offered ${dayLabel(s.date)} ${s.label} for ${b.ref}.`
    );


  const approve = () => act(() => api.post(`/app-admin/bookings/${b.ref}/approve-request`), `Request on ${b.ref} approved.`);

  const values = valuesFor({ ref: b.ref, name: b.customerName, date: b.slot.date, start: b.slot.start });
  const toggle = (c: 'reject' | 'decline' | 'message') => setComposer((v) => (v === c ? null : c));

  const best = workers?.find((w) => w.fits);
  const req = b.openRequest;

  return (
    <div className="glass-card p-5 space-y-4">
      {/* Top line */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-secondary/10 text-secondary px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider">
          {KIND_LABEL[kind]}
        </span>
        <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">{b.ref}</span>
        {b.firstBooking && (
          <span className="rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-300 px-2.5 py-0.5 text-[10px] font-bold">
            First booking
          </span>
        )}
        {b.noShows > 0 && (
          <span className="rounded-full bg-amber-500/15 text-amber-600 px-2.5 py-0.5 text-[10px] font-bold">
            {b.noShows} no-show{b.noShows > 1 ? 's' : ''}
          </span>
        )}
        <span className={`ml-auto rounded-full px-3 py-0.5 text-[10px] font-bold flex items-center gap-1 ${waitTone(b)}`}>
          <Clock className="h-3 w-3" />
          {b.overdue ? 'Overdue · ' : ''}waiting {waitText(b.waitingMinutes)}
        </span>
      </div>

      {/* Details */}
      <div className="grid gap-3 sm:grid-cols-2 text-xs">
        <div className="space-y-1.5">
          <div className="font-semibold text-slate-800 dark:text-slate-100 text-sm">{b.customerName || 'New customer'}</div>
          <a href={`tel:${b.phone}`} className="flex items-center gap-1.5 text-secondary font-semibold">
            <Phone className="h-3.5 w-3.5" /> {b.phone}
          </a>
          {b.recipient && (
            <div className="text-slate-500">
              At the car: {b.recipient.name} · {b.recipient.phone}
            </div>
          )}
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <Car className="h-3.5 w-3.5" /> {b.car.model || '—'} ({b.car.type})
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
            <CalendarClock className="h-3.5 w-3.5" /> {dayLabel(b.slot.date)} · {b.slot.label}
          </div>
          <div className="text-slate-600 dark:text-slate-300">
            {b.service.name}
            {b.extras.length > 0 && ` + ${b.extras.map((e: any) => `${e.name}${e.qty > 1 ? ` ×${e.qty}` : ''}`).join(', ')}`}
          </div>
          <div className="text-slate-600 dark:text-slate-300">
            Bill <b>{rupees(b.bill.total)}</b>
            {b.bill.discounts.length > 0 &&
              ` (${b.bill.discounts.map((d: any) => `${d.code || d.name || d.kind} −${rupees(d.amount)}`).join(', ')})`}
            {b.bill.lateCancelFee > 0 && ` incl. ${rupees(b.bill.lateCancelFee)} late fee`}
          </div>
        </div>
        <div className="sm:col-span-2 flex items-start gap-1.5 text-slate-600 dark:text-slate-300">
          <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>
            {b.address.line}
            {b.address.pincode && ` · ${b.address.pincode}`}
            {b.address.parking && ` · ${b.address.parking}`}{' '}
            <span
              className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                b.coverage === 'covered'
                  ? 'bg-emerald-500/15 text-emerald-600'
                  : b.coverage === 'notCovered'
                    ? 'bg-red-500/15 text-red-600'
                    : 'bg-slate-500/15 text-slate-500'
              }`}
            >
              {b.coverage === 'covered' ? 'Covered' : b.coverage === 'notCovered' ? 'Not covered' : 'Not checked'}
            </span>
            {b.mapUrl && (
              <a href={b.mapUrl} target="_blank" rel="noreferrer" className="ml-2 text-secondary font-semibold">
                Open map
              </a>
            )}
          </span>
        </div>
        {b.notes && <div className="sm:col-span-2 rounded-lg bg-slate-100 dark:bg-slate-800/60 px-3 py-2 text-slate-600 dark:text-slate-300">“{b.notes}”</div>}
      </div>

      {/* What the customer asked */}
      {kind === 'customerRequest' && req && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs space-y-1">
          {req.kind === 'cancel' && (
            <>
              <div className="font-bold text-slate-800 dark:text-slate-100">Wants to cancel{req.reason ? `: ${req.reason}` : ''}</div>
              <div className="text-slate-600 dark:text-slate-300">
                {req.fee > 0 ? `Late cancel: ${rupees(req.fee)} will be added to their next booking.` : 'Free cancel (more than 2 hours before).'}
              </div>
            </>
          )}
          {req.kind === 'changeTime' && (
            <div className="font-bold text-slate-800 dark:text-slate-100">
              Wants to move to {dayLabel(req.slot.date)} at {req.slot.start}
            </div>
          )}
          {req.kind === 'keepAsPlanned' && (
            <div className="font-bold text-slate-800 dark:text-slate-100">Rain: car is in covered parking, keep the wash as planned</div>
          )}
        </div>
      )}
      {kind === 'needsNewTime' && (
        <div className="text-xs text-slate-500">The customer declined the offered time, or it expired. Offer another time or turn it down.</div>
      )}
      {kind === 'carSizeWaiting' && (
        <div className="text-xs text-slate-500">The customer didn’t answer the new car size in time. Call them, or offer another time.</div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600">
          <AlertTriangle className="h-4 w-4" /> {error}
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2">
        {needsWorker &&
          (workers === null ? (
            <span className="text-xs text-slate-400">Finding the best worker…</span>
          ) : best ? (
            <>
              <button
                disabled={busy}
                onClick={() => confirmWith(best)}
                className="btn-blue-gradient rounded-xl px-5 py-2.5 text-xs font-bold text-white flex items-center gap-2 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Confirm with {best.name}
                {best.km !== null && <span className="opacity-80">· {best.km} km</span>}
              </button>
              {best.overLimit && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-600 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> Far: over the km limit
                </span>
              )}
              <button onClick={() => setShowWorkers((v) => !v)} className="text-xs font-semibold text-secondary flex items-center gap-1">
                <UserCog className="h-3.5 w-3.5" /> Change
              </button>
            </>
          ) : (
            <span className="text-xs font-semibold text-red-600">No worker is free at this time.</span>
          ))}

        {kind === 'customerRequest' && (
          <>
            <button
              disabled={busy}
              onClick={approve}
              className="btn-blue-gradient rounded-xl px-5 py-2.5 text-xs font-bold text-white flex items-center gap-2 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {req?.kind === 'cancel' ? (req.fee > 0 ? `Approve cancel (+${rupees(req.fee)} fee)` : 'Approve cancel') : 'Approve'}
            </button>
            <button
              disabled={busy}
              onClick={() => toggle('decline')}
              aria-expanded={composer === 'decline'}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold"
            >
              Decline
            </button>
          </>
        )}

        {kind !== 'customerRequest' || req?.kind === 'changeTime' ? (
          <button
            disabled={busy}
            onClick={loadSlots}
            className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5"
          >
            <CalendarClock className="h-3.5 w-3.5" /> Offer another time
          </button>
        ) : null}

        {(kind === 'newRequest' || kind === 'needsNewTime') && (
          <button
            disabled={busy}
            onClick={() => toggle('reject')}
            aria-expanded={composer === 'reject'}
            className="rounded-xl px-4 py-2.5 text-xs font-semibold text-red-600 flex items-center gap-1.5"
          >
            <XCircle className="h-3.5 w-3.5" /> Turn down
          </button>
        )}

        <button
          disabled={busy}
          onClick={() => toggle('message')}
          aria-expanded={composer === 'message'}
          className="rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-500 flex items-center gap-1.5"
        >
          <MessageSquare className="h-3.5 w-3.5" /> Message customer
        </button>
      </div>

      {/* Other workers */}
      {showWorkers && workers && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {workers.map((w) => (
            <div key={w.workerId} className="flex items-center gap-3 px-4 py-2.5">
              <span className="font-semibold text-slate-800 dark:text-slate-100 w-32 truncate">{w.name}</span>
              <span className="text-slate-500 w-40">
                {w.km === null ? 'distance unknown' : `${w.km} km ${w.road ? 'by road ' : ''}from ${w.from === 'home' ? 'home' : 'previous job'}${w.road ? '' : ' (straight line)'}`}
                {w.overLimit && <span className="ml-1 font-bold text-amber-600">far</span>}
              </span>
              <span className="text-slate-500">{w.jobsThatDay} job{w.jobsThatDay === 1 ? '' : 's'} that day</span>
              <span className="ml-auto">
                {w.fits ? (
                  <button disabled={busy} onClick={() => confirmWith(w)} className="font-bold text-secondary">
                    Confirm with {w.name}
                  </button>
                ) : (
                  <span className="text-slate-400">Busy</span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Free times */}
      {slots && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Next free times:</span>
          {slots.length === 0 && <span className="text-red-600 font-semibold">None in the booking window.</span>}
          {slots.map((s) => (
            <button
              key={`${s.date}${s.start}`}
              disabled={busy}
              onClick={() => offer(s)}
              className="rounded-full border border-secondary/40 px-3 py-1.5 font-semibold text-secondary hover:bg-secondary/10"
            >
              {dayLabel(s.date)} · {s.label}
            </button>
          ))}
        </div>
      )}

      {/* Message boxes: ready texts from App Catalog & Rules › Message templates */}
      {composer === 'reject' && (
        <MessageComposer
          kinds={['reject']}
          values={values}
          sendLabel="Turn down"
          danger
          note="Shown on the booking in the app and sent on WhatsApp; the booking is closed."
          send={async (reason) => {
            draft.current = (await api.post(`/app-admin/bookings/${b.ref}/reject`, { reason })).data.whatsapp;
          }}
          onDone={() => onDone(`${b.ref} turned down.`, draft.current)}
          onCancel={() => setComposer(null)}
        />
      )}
      {composer === 'decline' && (
        <MessageComposer
          kinds={['decline']}
          values={values}
          sendLabel="Decline request"
          note="Shown on the booking in the app and sent on WhatsApp; the booking stays as it was."
          send={async (message) => {
            draft.current = (await api.post(`/app-admin/bookings/${b.ref}/decline-request`, { message })).data.whatsapp;
          }}
          onDone={() => onDone(`Request on ${b.ref} declined.`, draft.current)}
          onCancel={() => setComposer(null)}
        />
      )}
      {composer === 'message' && (
        <MessageComposer
          kinds={['late', 'general', 'rain']}
          values={values}
          send={async (text) => {
            draft.current = (await api.post(`/app-admin/bookings/${b.ref}/message`, { text })).data.whatsapp;
          }}
          onDone={() => {
            setComposer(null);
            onDone(`Message sent for ${b.ref}.`, draft.current);
          }}
          onCancel={() => setComposer(null)}
        />
      )}
    </div>
  );
};

// ── Phone booking ─────────────────────────────────────────────────────────────

const PhoneBooking: React.FC<{ onClose: () => void; onDone: (msg: string) => void }> = ({ onClose, onDone }) => {
  const [services, setServices] = useState<any[]>([]);
  const [f, setF] = useState({
    phone: '',
    name: '',
    serviceId: 'wash-full',
    carType: 'hatchback',
    carModel: '',
    date: '',
    start: '',
    flat: '',
    building: '',
    area: '',
    landmark: '',
    pincode: '',
    notes: '',
    confirmNow: true,
  });
  const [slots, setSlots] = useState<Slot[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    api.get('/app-admin/catalog').then((r) => setServices(r.data.services.filter((s: any) => s.active)));
  }, []);

  useEffect(() => {
    if (!f.date) return;
    set('start', '');
    api
      .get(`/app-admin/availability?serviceId=${f.serviceId}&car=${f.carType}&date=${f.date}`)
      .then((r) => setSlots(r.data.slots.filter((s: Slot) => s.open)))
      .catch((e) => {
        setSlots([]);
        setError(errMsg(e));
      });
  }, [f.date, f.serviceId, f.carType]);

  const svc = services.find((s) => s.serviceId === f.serviceId);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/app-admin/phone-bookings', {
        phone: f.phone.trim(),
        name: f.name,
        serviceId: f.serviceId,
        car: { type: f.carType, model: f.carModel },
        slot: { date: f.date, start: f.start },
        address: { flat: f.flat, building: f.building, area: f.area, landmark: f.landmark, pincode: f.pincode },
        notes: f.notes,
        confirmNow: f.confirmNow,
      });
      const b = r.data.booking;
      onDone(`${b.ref} booked for ${b.phone}: ${rupees(b.bill.total)}, ${b.status === 'confirmed' ? `confirmed with ${b.workerName}` : 'waiting in the Inbox'}.`);
      onClose();
    } catch (e: any) {
      const alt = e?.response?.data?.details?.alternatives as Slot[] | undefined;
      setError(errMsg(e) + (alt?.length ? ` Free: ${alt.slice(0, 3).map((s) => `${dayLabel(s.date)} ${s.start}`).join(', ')}` : ''));
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs';
  const label = 'block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1';

  return (
    <div role="dialog" aria-modal="true" aria-label="New phone booking" className="fixed inset-0 z-[1000] flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="glass-panel w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 p-6 space-y-4 mt-10">
        <div className="flex items-center">
          <h3 className="text-base font-bold text-slate-800 dark:text-white">New phone booking</h3>
          <button onClick={onClose} className="ml-auto text-slate-400" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="text-xs text-slate-500">Same prices, offers and capacity as the app. The customer sees it in the app with this phone number.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={label}>Mobile</span>
            <input className={input} value={f.phone} maxLength={10} onChange={(e) => set('phone', e.target.value.replace(/\D/g, ''))} />
          </label>
          <label className="block">
            <span className={label}>Name</span>
            <input className={input} value={f.name} onChange={(e) => set('name', e.target.value)} />
          </label>
          <label className="block col-span-2">
            <span className={label}>Service</span>
            <select className={input} value={f.serviceId} onChange={(e) => set('serviceId', e.target.value)}>
              {services.map((s) => (
                <option key={s.serviceId} value={s.serviceId}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>Car size</span>
            <select className={input} value={f.carType} onChange={(e) => set('carType', e.target.value)}>
              {['hatchback', 'sedan', 'suv', 'luxury'].map((c) => (
                <option key={c} value={c}>
                  {c} {svc ? `· ${rupees(svc.prices[c])}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>Car model</span>
            <input className={input} value={f.carModel} onChange={(e) => set('carModel', e.target.value)} />
          </label>
          <label className="block">
            <span className={label}>Day</span>
            <input type="date" className={input} value={f.date} onChange={(e) => set('date', e.target.value)} />
          </label>
          <label className="block">
            <span className={label}>Time</span>
            <select className={input} value={f.start} onChange={(e) => set('start', e.target.value)} disabled={!f.date}>
              <option value="">{f.date ? (slots.length ? 'Pick a time' : 'No free time') : 'Pick a day first'}</option>
              {slots.map((s) => (
                <option key={s.start} value={s.start}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>House / flat</span>
            <input className={input} value={f.flat} onChange={(e) => set('flat', e.target.value)} />
          </label>
          <label className="block">
            <span className={label}>Building</span>
            <input className={input} value={f.building} onChange={(e) => set('building', e.target.value)} />
          </label>
          <label className="block col-span-2">
            <span className={label}>Area</span>
            <input className={input} value={f.area} onChange={(e) => set('area', e.target.value)} />
          </label>
          <label className="block">
            <span className={label}>Landmark</span>
            <input className={input} value={f.landmark} onChange={(e) => set('landmark', e.target.value)} />
          </label>
          <label className="block">
            <span className={label}>Pincode</span>
            <input className={input} value={f.pincode} maxLength={6} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))} />
          </label>
          <label className="block col-span-2">
            <span className={label}>Notes for the team</span>
            <input className={input} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>
          <label className="col-span-2 flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <input type="checkbox" checked={f.confirmNow} onChange={(e) => set('confirmNow', e.target.checked)} />
            Confirm now with the suggested worker (sends the WhatsApp)
          </label>
        </div>
        {error && <div className="rounded-lg bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600">{error}</div>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-500">
            Cancel
          </button>
          <button
            disabled={busy || f.phone.length !== 10 || !f.start || !f.flat || f.area.trim().length < 3}
            onClick={submit}
            className="btn-blue-gradient rounded-xl px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            Book
          </button>
        </div>
      </div>
    </div>
  );
};

// ── A worker can't come (G4) ──────────────────────────────────────────────────

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const WorkerOff: React.FC<{ onClose: () => void; onDone: (msg: string) => void }> = ({ onClose, onDone }) => {
  const [workers, setWorkers] = useState<any[]>([]);
  const [workerId, setWorkerId] = useState('');
  const [date, setDate] = useState(todayKey());
  const [reason, setReason] = useState('Sick');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/workers?company=CleanCruisers&status=active')
      .then((r) => setWorkers((r.data || []).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)))))
      .catch((e) => setError(errMsg(e)));
  }, []);

  const name = workers.find((w) => w._id === workerId)?.name ?? 'The worker';

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post(`/app-admin/workers/${workerId}/unavailable`, { date, reason });
      const { moved = [], inProgress = [], otherJobs = 0 } = r.data || {};
      const parts = [`${name} is off on ${dayLabel(date)}.`];
      parts.push(
        moved.length
          ? `${moved.length} app booking${moved.length > 1 ? 's' : ''} moved to "Needs a new worker" below; the customers still see Confirmed.`
          : 'No app bookings to move.'
      );
      if (inProgress.length) parts.push(`Already on the way or started: ${inProgress.join(', ')}. Call these customers.`);
      if (otherJobs) parts.push(`${otherJobs} job${otherJobs > 1 ? 's' : ''} made in ShineStaff stay${otherJobs > 1 ? '' : 's'} with ${name}: move ${otherJobs > 1 ? 'them' : 'it'} in Job Scheduling.`);
      onDone(parts.join(' '));
      onClose();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs';
  const label = 'block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1';

  return (
    <div className="glass-card p-5 space-y-4" role="region" aria-label="A worker can't come">
      <div className="flex items-center gap-2">
        <UserX className="h-4 w-4 text-rose-500" />
        <h3 className="text-sm font-bold text-slate-800 dark:text-white">A worker can’t come</h3>
        <button onClick={onClose} className="ml-auto text-slate-400" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Sick, bike broke down, family emergency. Marks one day of leave and puts their confirmed app bookings that day back in the Inbox for a
        new worker. Customers keep seeing “Confirmed”.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={label}>Worker</span>
          <select className={input} value={workerId} onChange={(e) => { setWorkerId(e.target.value); setSure(false); }}>
            <option value="">Pick a worker</option>
            {workers.map((w) => (
              <option key={w._id} value={w._id}>
                {w.name} ({w.company})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={label}>Day</span>
          <input type="date" className={input} value={date} min={todayKey()} onChange={(e) => { setDate(e.target.value); setSure(false); }} />
        </label>
        <label className="block">
          <span className={label}>Reason (staff only)</span>
          <input className={input} value={reason} maxLength={80} onChange={(e) => setReason(e.target.value)} />
        </label>
      </div>
      {error && <div className="rounded-lg bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600">{error}</div>}
      <div className="flex flex-wrap items-center gap-2">
        {!sure ? (
          <button
            disabled={!workerId || !date}
            onClick={() => setSure(true)}
            className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            Mark off and move their jobs
          </button>
        ) : (
          <>
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {name} off on {dayLabel(date)}?
            </span>
            <button disabled={busy} onClick={submit} className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">
              Yes, mark off
            </button>
            <button disabled={busy} onClick={() => setSure(false)} className="rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-500">
              Back
            </button>
          </>
        )}
      </div>
    </div>
  );
};

// ── Page ──────────────────────────────────────────────────────────────────────

const AdminAppInbox: React.FC = () => {
  const [items, setItems] = useState<Array<{ kind: Kind; booking: any; whatsapp?: WhatsAppDraft | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  // The last customer message to send by hand, kept so it can be sent again
  // if WhatsApp didn't open.
  const [wa, setWa] = useState<{ draft: WhatsAppDraft; opened: boolean } | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [offOpen, setOffOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | Kind>('all');

  const load = useCallback(async () => {
    try {
      const r = await api.get('/app-admin/inbox');
      setItems(r.data.items);
    } catch (e) {
      setNotice(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    const onSocket = (e: any) => {
      if (String(e.detail?.type ?? '').startsWith('APP_')) load();
    };
    window.addEventListener('socket-update', onSocket);
    return () => {
      clearInterval(t);
      window.removeEventListener('socket-update', onSocket);
    };
  }, [load]);

  const done: Done = (msg, draft) => {
    setNotice(msg);
    setWa(draft ? { draft, opened: openWhatsApp(draft) } : null);
    window.dispatchEvent(new CustomEvent('app-inbox-changed'));
    load();
  };

  const shown = filter === 'all' ? items : items.filter((i) => i.kind === filter);
  const counts = items.reduce<Record<string, number>>((m, i) => ({ ...m, [i.kind]: (m[i.kind] ?? 0) + 1 }), {});

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-800 dark:text-white flex items-center gap-2">
            <Inbox className="h-5 w-5 text-secondary" /> App Inbox
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            CleanCruisers app bookings and customer requests that need a decision. The app promises a reply within 2 working hours.
          </p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            onClick={() => setOffOpen((v) => !v)}
            aria-expanded={offOpen}
            className="rounded-xl border border-rose-300 dark:border-rose-900/60 px-4 py-2.5 text-xs font-bold text-rose-600 flex items-center gap-2"
          >
            <UserX className="h-4 w-4" /> Worker can’t come
          </button>
          <button onClick={() => setPhoneOpen(true)} className="btn-blue-gradient rounded-xl px-4 py-2.5 text-xs font-bold text-white flex items-center gap-2">
            <PhoneCall className="h-4 w-4" /> New phone booking
          </button>
          <button onClick={load} className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2.5 text-xs font-semibold" aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {offOpen && <WorkerOff onClose={() => setOffOpen(false)} onDone={done} />}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> {notice}
          {wa && (
            <a
              href={waLink(wa.draft)}
              target="cc-whatsapp"
              rel="noreferrer"
              className={`ml-2 rounded-lg px-3 py-1.5 font-bold flex items-center gap-1.5 ${
                wa.opened ? 'text-emerald-700 dark:text-emerald-300 underline' : 'bg-emerald-600 text-white'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {wa.opened ? 'WhatsApp opened: tap Send there. Open again' : 'Send it to the customer on WhatsApp'}
            </a>
          )}
          <button
            onClick={() => {
              setNotice('');
              setWa(null);
            }}
            className="ml-auto"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 pb-px">
        {(['all', 'newRequest', 'customerRequest', 'reassign', 'needsNewTime', 'carSizeWaiting', 'invoiceNotSent'] as const).map((k) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            className={`rounded-t-lg px-3 py-2 text-xs font-semibold border-b-2 ${
              filter === k ? 'border-secondary text-secondary' : 'border-transparent text-slate-400 hover:text-slate-600'
            }`}
          >
            {k === 'all' ? 'All' : KIND_LABEL[k]} ({k === 'all' ? items.length : counts[k] ?? 0})
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div key={n} className="animate-shimmer h-40 w-full rounded-2xl" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="glass-card py-16 text-center text-sm text-slate-400">Nothing waiting. New app bookings will appear here with a sound.</div>
      ) : (
        <div className="space-y-4">
          {shown.map((i) =>
            i.kind === 'invoiceNotSent' ? (
              <InvoiceCard key={`${i.booking.ref}-${i.kind}`} b={i.booking} whatsapp={i.whatsapp ?? null} onDone={(m) => done(m)} />
            ) : (
              <Card key={`${i.booking.ref}-${i.kind}`} kind={i.kind} b={i.booking} onDone={done} />
            )
          )}
        </div>
      )}

      {phoneOpen && createPortal(<PhoneBooking onClose={() => setPhoneOpen(false)} onDone={done} />, document.body)}
    </div>
  );
};

export default AdminAppInbox;
