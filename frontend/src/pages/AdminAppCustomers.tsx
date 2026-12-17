// CleanCruisers app: everyone who signed up in the app. Name, number, car,
// bookings, CleanCredit and referrals; click a customer for their addresses,
// bookings, credit history and plans. Read-only.

import React, { useEffect, useState } from 'react';
import api from '../utils/api';
import { Users, Search, X, ChevronLeft, ChevronRight, AlertTriangle, MapPin } from 'lucide-react';

const errMsg = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';

const CAR: Record<string, string> = { hatchback: 'Hatchback', sedan: 'Sedan', suv: 'SUV', luxury: 'Luxury' };
const STATE: Record<string, string> = {
  requested: 'Requested',
  confirmed: 'Confirmed',
  onTheWay: 'On the way',
  inService: 'Cleaning',
  rescheduleNeeded: 'New time needed',
  completed: 'Done',
  cancelled: 'Cancelled',
  missed: 'Customer not there',
  unableToServe: 'Not taken',
};
const CREDIT_KIND: Record<string, string> = {
  cashback: 'Cashback',
  referral: 'Referral',
  rain: 'Rain',
  goodwill: 'Goodwill',
  used: 'Used',
  returned: 'Returned',
  expired: 'Expired',
};

const rupees = (n: number | null | undefined) => (n == null ? '–' : `₹${n.toLocaleString('en-IN')}`);
const phoneLabel = (p: string) => `+91 ${p.slice(0, 5)} ${p.slice(5)}`;
const day = (key: string | null | undefined) =>
  key ? new Date(`${key.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
const clock = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
};
const carText = (c: { type: string; model: string } | null) => (c ? [CAR[c.type] ?? c.type, c.model].filter(Boolean).join(' · ') : '–');

const th = 'px-3 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-slate-400';
const td = 'px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap';
const card = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';

const Stat: React.FC<{ label: string; value: number | undefined }> = ({ label, value }) => (
  <div className={`${card} px-4 py-3`}>
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
    <div className="text-2xl font-bold text-slate-800 dark:text-white">{value ?? '–'}</div>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="space-y-2">
    <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{title}</h4>
    {children}
  </div>
);

const Empty: React.FC<{ text: string }> = ({ text }) => <p className="text-xs text-slate-400">{text}</p>;

const CustomerPanel: React.FC<{ phone: string; onClose: () => void; onOpen: (p: string) => void }> = ({ phone, onClose, onOpen }) => {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    setD(null);
    setErr('');
    api
      .get(`/app-admin/customers/${phone}`)
      .then((r) => setD(r.data))
      .catch((e) => setErr(errMsg(e)));
  }, [phone]);

  const c = d?.customer;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div
        className="h-full w-full max-w-xl overflow-y-auto bg-white dark:bg-slate-950 p-5 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Customer details"
      >
        <div className="flex items-start gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-800 dark:text-white">{c ? c.name || 'No name yet' : 'Customer'}</h3>
            <p className="text-xs text-slate-500">{phoneLabel(phone)}</p>
          </div>
          <button onClick={onClose} className="ml-auto rounded-lg border border-slate-300 dark:border-slate-700 p-2" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {err && (
          <div className="flex items-center gap-2 rounded-xl bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-600">
            <AlertTriangle className="h-4 w-4" /> {err}
          </div>
        )}
        {!d && !err && <Empty text="Loading…" />}

        {c && (
          <>
            <div className="grid grid-cols-2 gap-3 text-xs">
              {[
                ['Car', carText(c.car)],
                ['Joined', day(c.joinedAt)],
                ['CleanCredit', rupees(c.credit)],
                ['Their friend code', c.referralCode],
                ['Joined with code of', c.referredBy ? phoneLabel(c.referredBy) : '–'],
                ['Late fee due', rupees(c.lateFeeDue)],
                ['Customer not there', String(c.noShows)],
              ].map(([k, v]) => (
                <div key={k} className={`${card} px-3 py-2`}>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k}</div>
                  <div className="font-semibold text-slate-800 dark:text-white">{v}</div>
                </div>
              ))}
            </div>

            <Section title={`Addresses (${d.addresses.length})`}>
              {d.addresses.length === 0 && <Empty text="No saved address." />}
              {d.addresses.map((a: any) => (
                <div key={a.id} className={`${card} px-3 py-2 text-xs`}>
                  <span className="font-semibold capitalize">{a.label}</span>
                  {a.isDefault && <span className="ml-2 rounded-full bg-emerald-500/10 px-2 text-[10px] font-bold text-emerald-700">Default</span>}
                  {a.coverage === 'notCovered' && <span className="ml-2 rounded-full bg-amber-500/10 px-2 text-[10px] font-bold text-amber-700">Not covered</span>}
                  <div className="text-slate-500">{a.line}</div>
                </div>
              ))}
            </Section>

            <Section title={`Bookings (${d.bookings.length})`}>
              {d.bookings.length === 0 && <Empty text="No bookings yet." />}
              {d.bookings.length > 0 && (
                <div className={`${card} overflow-x-auto`}>
                  <table className="w-full">
                    <thead>
                      <tr><th className={th}>Booking</th><th className={th}>When</th><th className={th}>Service</th><th className={th}>Status</th><th className={th}>Total</th></tr>
                    </thead>
                    <tbody>
                      {d.bookings.map((b: any) => (
                        <tr key={b.ref} className="border-t border-slate-100 dark:border-slate-800">
                          <td className={`${td} font-mono`}>{b.ref}</td>
                          <td className={td}>{day(b.date)}, {clock(b.startMinute)}</td>
                          <td className={td}>{b.title || b.serviceId}</td>
                          <td className={td}>{STATE[b.status] ?? b.status}</td>
                          <td className={td}>{rupees(b.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <Section title="Plans">
              {d.plans.length === 0 && <Empty text="No plan." />}
              {d.plans.map((p: any) => (
                <div key={p.id} className={`${card} px-3 py-2 text-xs`}>
                  <span className="font-semibold">{p.name}</span> · {p.status} · {p.visitsUsed}/{p.visitsTotal} visits used
                  {p.endsOn && <span className="text-slate-500"> · ends {day(p.endsOn)}</span>}
                </div>
              ))}
            </Section>

            <Section title="CleanCredit history">
              {d.credit.length === 0 && <Empty text="No credit yet." />}
              {d.credit.map((e: any, i: number) => (
                <div key={i} className="flex items-center gap-3 text-xs border-b border-slate-100 dark:border-slate-800 py-1.5">
                  <span className="w-24 text-slate-500">{day(e.at)}</span>
                  <span className="w-20 font-semibold">{CREDIT_KIND[e.kind] ?? e.kind}</span>
                  <span className="flex-1 text-slate-500 truncate">{e.note}{e.bookingRef ? ` (${e.bookingRef})` : ''}</span>
                  <span className={e.amount < 0 ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>
                    {e.amount < 0 ? '−' : '+'}{rupees(Math.abs(e.amount))}
                  </span>
                </div>
              ))}
            </Section>

            <Section title={`Friends who joined with their code (${d.referred.length})`}>
              {d.referred.length === 0 && <Empty text="Nobody yet." />}
              {d.referred.map((r: any) => (
                <button
                  key={r.phone}
                  onClick={() => onOpen(r.phone)}
                  className={`${card} w-full px-3 py-2 text-left text-xs hover:border-emerald-500`}
                >
                  <span className="font-semibold">{r.name || 'No name yet'}</span> · {phoneLabel(r.phone)} · joined {day(r.joinedAt)}
                </button>
              ))}
            </Section>
          </>
        )}
      </div>
    </div>
  );
};

/** "Notify me when we launch": where people outside the served area are waiting. */
const WaitingAreas: React.FC = () => {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    api
      .get('/app-admin/waiting-areas')
      .then((r) => setD(r.data))
      .catch((e) => setErr(errMsg(e)));
  }, []);
  const people = d ? (showAll ? d.recent : d.recent.slice(0, 10)) : [];
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
          <MapPin className="h-4 w-4 text-secondary" /> Waiting areas
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">
          People outside our area who tapped "Notify me when we launch" in the app. Message them on WhatsApp when we start there.
        </p>
      </div>
      {err && <p className="text-xs font-semibold text-red-600">{err}</p>}
      {d && d.total === 0 && <Empty text="Nobody is waiting yet." />}
      {d && d.total > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Pincode</th>
                  <th className={th}>People</th>
                  <th className={th}>Areas they typed</th>
                  <th className={th}>Last asked</th>
                </tr>
              </thead>
              <tbody>
                {d.areas.map((a: any) => (
                  <tr key={a.pincode} className="border-t border-slate-100 dark:border-slate-800">
                    <td className={`${td} font-semibold`}>{a.pincode}</td>
                    <td className={td}>{a.count}</td>
                    <td className={`${td} whitespace-normal`}>{a.areas.join(', ') || '–'}</td>
                    <td className={td}>{day(a.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Name</th>
                  <th className={th}>Mobile</th>
                  <th className={th}>Pincode</th>
                  <th className={th}>Area</th>
                  <th className={th}>Asked</th>
                </tr>
              </thead>
              <tbody>
                {people.map((x: any) => (
                  <tr key={x.phone} className="border-t border-slate-100 dark:border-slate-800">
                    <td className={`${td} font-semibold`}>{x.name || <span className="text-slate-400 font-normal">No name yet</span>}</td>
                    <td className={td}>
                      <a href={`https://wa.me/91${x.phone}`} target="_blank" rel="noreferrer" className="text-secondary hover:underline">
                        {phoneLabel(x.phone)}
                      </a>
                    </td>
                    <td className={td}>{x.pincode || '–'}</td>
                    <td className={`${td} whitespace-normal`}>{x.area || '–'}</td>
                    <td className={td}>{day(x.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {d.recent.length > 10 && (
              <button onClick={() => setShowAll(!showAll)} className="w-full border-t border-slate-100 dark:border-slate-800 py-2 text-xs font-semibold text-secondary">
                {showAll ? 'Show fewer' : `Show all ${d.recent.length}`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const AdminAppCustomers: React.FC = () => {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  // Search a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    setErr('');
    api
      .get('/app-admin/customers', { params: { q: search || undefined, page } })
      .then((r) => setData(r.data))
      .catch((e) => setErr(errMsg(e)));
  }, [search, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-800 dark:text-white flex items-center gap-2">
          <Users className="h-5 w-5 text-secondary" /> App customers
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">Everyone who signed up in the CleanCruisers app. Click a customer for their bookings, addresses and CleanCredit.</p>
      </div>

      <div className="grid grid-cols-3 gap-3 max-w-xl">
        <Stat label="Customers" value={data?.stats.all} />
        <Stat label="Joined this week" value={data?.stats.joinedThisWeek} />
        <Stat label="Booked at least once" value={data?.stats.booked} />
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or mobile number"
          aria-label="Search name or mobile number"
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm"
        />
      </div>

      {err && (
        <div className="flex items-center gap-2 rounded-xl bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-600">
          <AlertTriangle className="h-4 w-4" /> {err}
        </div>
      )}

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full">
          <thead>
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Mobile</th>
              <th className={th}>Car</th>
              <th className={th}>Joined</th>
              <th className={th}>Bookings</th>
              <th className={th}>Last booking</th>
              <th className={th}>CleanCredit</th>
              <th className={th}>Joined with code of</th>
            </tr>
          </thead>
          <tbody>
            {data?.customers.map((c: any) => (
              <tr
                key={c.phone}
                onClick={() => setOpen(c.phone)}
                className="cursor-pointer border-t border-slate-100 dark:border-slate-800 hover:bg-emerald-500/5"
              >
                <td className={`${td} font-semibold`}>{c.name || <span className="text-slate-400 font-normal">No name yet</span>}</td>
                <td className={td}>{phoneLabel(c.phone)}</td>
                <td className={td}>{carText(c.car)}</td>
                <td className={td}>{day(c.joinedAt)}</td>
                <td className={td}>{c.bookings}{c.bookings > 0 && <span className="text-slate-400"> ({c.completed} done)</span>}</td>
                <td className={td}>{day(c.lastBookingDate)}</td>
                <td className={td}>{rupees(c.credit)}</td>
                <td className={td}>{c.referredBy ? phoneLabel(c.referredBy) : '–'}</td>
              </tr>
            ))}
            {data && data.customers.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-xs text-slate-400">
                  {search ? 'No customer matches that search.' : 'No one has signed up in the app yet.'}
                </td>
              </tr>
            )}
            {!data && !err && (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-xs text-slate-400">Loading…</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > data.pageSize && (
        <div className="flex items-center gap-3 text-xs">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-slate-300 dark:border-slate-700 p-2 disabled:opacity-40" aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span>Page {page} of {pages} · {data.total} customers</span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border border-slate-300 dark:border-slate-700 p-2 disabled:opacity-40" aria-label="Next page">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      <WaitingAreas />

      {open && <CustomerPanel phone={open} onClose={() => setOpen(null)} onOpen={setOpen} />}
    </div>
  );
};

export default AdminAppCustomers;
