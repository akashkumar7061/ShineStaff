// CleanCruisers app: one day on one screen (parity spec G4, G6). Each
// worker's jobs on a timeline, bookings still without a worker, late starts,
// rain for bookings in open parking, and the end-of-day money summary.

import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../utils/api';
import MessageComposer, { valuesFor } from '../components/MessageComposer';
import { CalendarDays, ChevronLeft, ChevronRight, CloudRain, RefreshCw, AlertTriangle, CheckCircle2, X } from 'lucide-react';

interface BoardJob {
  jobId: string;
  ref: string | null;
  title: string;
  customerName: string;
  company: string;
  area: string;
  start: number;
  end: number;
  status: string;
  appStatus: string | null;
  late: boolean;
  covered: boolean | null;
  total: number | null;
  paid: boolean;
  method: 'cash' | 'upi' | null;
}

interface Board {
  date: string;
  workers: Array<{ workerId: string; name: string; company: string; off: string | null; works: boolean; jobs: BoardJob[] }>;
  unassigned: BoardJob[];
  late: BoardJob[];
  rainCandidates: BoardJob[];
  endOfDay: { completed: number; unpaid: BoardJob[]; cash: number; upi: number; missed: number; tomorrowWaiting: number; tomorrowConfirmed: number };
}

const DAY_START = 7 * 60;
const DAY_END = 21 * 60;
const HOURS = Array.from({ length: (DAY_END - DAY_START) / 60 + 1 }, (_, i) => DAY_START + i * 60);

const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shift = (key: string, days: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return keyOf(new Date(y, m - 1, d + days));
};
const dayLabel = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
const clock = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};
const rupees = (n: number) => `₹${(n ?? 0).toLocaleString('en-IN')}`;
const errMsg = (e: any) => e?.response?.data?.message || 'Something went wrong. Please try again.';

const STATUS_LABEL: Record<string, string> = {
  pending: 'Assigned',
  accepted: 'Accepted',
  on_the_way: 'On the way',
  started: 'Cleaning',
  completed: 'Done',
  missed: 'Customer not there',
  rescheduled: 'Moved',
  pending_reschedule: 'New time offered',
  postponed: 'Postponed',
};

const blockTone = (j: BoardJob) => {
  if (j.status === 'completed') return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-200';
  if (j.status === 'missed') return 'bg-slate-500/15 border-slate-400/40 text-slate-600 dark:text-slate-300';
  if (j.status === 'started' || j.status === 'on_the_way') return 'bg-blue-500/15 border-blue-500/40 text-blue-800 dark:text-blue-200';
  if (j.company === 'SofaShine') return 'bg-violet-500/10 border-violet-400/40 text-violet-800 dark:text-violet-200';
  return 'bg-amber-500/10 border-amber-500/40 text-amber-900 dark:text-amber-200';
};

const pct = (m: number) => `${((Math.min(Math.max(m, DAY_START), DAY_END) - DAY_START) / (DAY_END - DAY_START)) * 100}%`;

const statusText = (j: BoardJob, unassigned: boolean) =>
  j.late
    ? 'Late'
    : unassigned
      ? j.appStatus === 'requested'
        ? 'Waiting to confirm'
        : j.appStatus === 'rescheduleNeeded'
          ? 'New time offered'
          : 'Needs a worker'
      : STATUS_LABEL[j.status] ?? j.status;

const Block: React.FC<{ j: BoardJob; unassigned?: boolean; onPick?: (j: BoardJob) => void }> = ({ j, unassigned = false, onPick }) => {
  const label = `${j.ref ?? j.title} · ${clock(j.start)} – ${clock(j.end)} · ${statusText(j, unassigned)}`;
  const cls = `absolute top-1 bottom-1 rounded-lg border px-2 py-1 overflow-hidden text-left text-[10px] leading-tight ${blockTone(j)} ${j.late ? 'ring-2 ring-red-500' : ''}`;
  const style = { left: pct(j.start), width: `calc(${pct(j.end)} - ${pct(j.start)})` };
  const body = (
    <>
      <div className="font-bold truncate">{j.ref ?? j.title}</div>
      <div className="truncate opacity-80">
        {clock(j.start)} · {statusText(j, unassigned)}
      </div>
    </>
  );
  // App bookings open a message box (running late, an update); ShineStaff jobs are shown only.
  return j.ref && onPick ? (
    <button type="button" className={`${cls} cursor-pointer hover:brightness-95`} style={style} title={`${label} · click to message the customer`} aria-label={`${label}. Message the customer`} onClick={() => onPick(j)}>
      {body}
    </button>
  ) : (
    <div className={cls} style={style} title={label}>
      {body}
    </div>
  );
};

const Lane: React.FC<{ label: React.ReactNode; jobs: BoardJob[]; muted?: string | null; unassigned?: boolean; onPick?: (j: BoardJob) => void }> = ({
  label,
  jobs,
  muted,
  unassigned,
  onPick,
}) => (
  <div className="grid grid-cols-[140px_1fr] items-stretch border-t border-slate-100 dark:border-slate-800 min-h-[54px]">
    <div className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 flex flex-col justify-center">
      {label}
      {muted && <span className="text-[10px] font-bold uppercase text-slate-400">{muted}</span>}
    </div>
    <div className={`relative ${muted ? 'bg-slate-100/60 dark:bg-slate-800/40' : ''}`}>
      {HOURS.map((h) => (
        <div key={h} className="absolute top-0 bottom-0 border-l border-slate-100 dark:border-slate-800" style={{ left: pct(h) }} />
      ))}
      {jobs.map((j) => (
        <Block key={j.jobId} j={j} unassigned={unassigned} onPick={onPick} />
      ))}
    </div>
  </div>
);

const Stat: React.FC<{ label: string; value: React.ReactNode; tone?: 'warn' | 'ok' }> = ({ label, value, tone }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 px-4 py-3">
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
    <div
      className={`text-lg font-extrabold tabular-nums ${
        tone === 'warn' ? 'text-red-600' : tone === 'ok' ? 'text-emerald-600' : 'text-slate-800 dark:text-white'
      }`}
    >
      {value}
    </div>
  </div>
);

const AdminAppDay: React.FC = () => {
  const [date, setDate] = useState(keyOf(new Date()));
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rainPick, setRainPick] = useState<Set<string>>(new Set());
  const [rainSure, setRainSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<BoardJob | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await api.get(`/app-admin/day?date=${date}`);
      setBoard(r.data);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [date]);

  useEffect(() => {
    setBoard(null);
    setRainPick(new Set());
    setRainSure(false);
    load();
    const t = setInterval(load, 60_000);
    const onSocket = (e: any) => {
      const type = String(e.detail?.type ?? '');
      if (type.startsWith('APP_') || type.startsWith('JOB_')) load();
    };
    window.addEventListener('socket-update', onSocket);
    return () => {
      clearInterval(t);
      window.removeEventListener('socket-update', onSocket);
    };
  }, [load]);

  const toggleRain = (ref: string) =>
    setRainPick((prev) => {
      const next = new Set(prev);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });

  const sendRain = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/app-admin/day/rain', { refs: [...rainPick] });
      const { done = [], failed = [] } = r.data;
      setNotice(
        `${done.length} customer${done.length === 1 ? '' : 's'} offered a new time with rain credit.` +
          (failed.length ? ` Not moved: ${failed.map((f: any) => `${f.ref} (${f.reason})`).join(', ')}.` : '')
      );
      setRainPick(new Set());
      setRainSure(false);
      window.dispatchEvent(new CustomEvent('app-inbox-changed'));
      load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const eod = board?.endOfDay;
  const jobCount = board ? board.workers.reduce((n, w) => n + w.jobs.length, 0) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-800 dark:text-white flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-secondary" /> App Day Board
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">Every worker’s day, bookings without a worker, late starts, rain and the day’s money. Click an app booking to message the customer.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => setDate(shift(date, -1))} className="rounded-lg border border-slate-300 dark:border-slate-700 p-2" aria-label="Previous day">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            aria-label="Day"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
          />
          <button onClick={() => setDate(shift(date, 1))} className="rounded-lg border border-slate-300 dark:border-slate-700 p-2" aria-label="Next day">
            <ChevronRight className="h-4 w-4" />
          </button>
          <button onClick={() => setDate(keyOf(new Date()))} className="rounded-lg px-3 py-2 text-xs font-semibold text-secondary">
            Today
          </button>
          <button onClick={load} className="rounded-lg border border-slate-300 dark:border-slate-700 p-2" aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> {notice}
          <button onClick={() => setNotice('')} className="ml-auto" aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-600">
          <AlertTriangle className="h-4 w-4" /> {error}
        </div>
      )}

      {!board ? (
        <div className="animate-shimmer h-64 w-full rounded-2xl" />
      ) : (
        <>
          <div className="text-sm font-bold text-slate-700 dark:text-slate-200">{dayLabel(board.date)}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <Stat label="Jobs" value={jobCount} />
            <Stat label="Without a worker" value={board.unassigned.length} tone={board.unassigned.length ? 'warn' : undefined} />
            <Stat label="Late starts" value={board.late.length} tone={board.late.length ? 'warn' : undefined} />
            <Stat label="App jobs done" value={eod!.completed} tone="ok" />
            <Stat label="Done, not paid" value={eod!.unpaid.length} tone={eod!.unpaid.length ? 'warn' : undefined} />
            <Stat label="Cash · UPI" value={`${rupees(eod!.cash)} · ${rupees(eod!.upi)}`} />
            <Stat label="Next day waiting" value={eod!.tomorrowWaiting} tone={eod!.tomorrowWaiting ? 'warn' : undefined} />
          </div>

          {/* Timeline */}
          <div className="glass-card overflow-x-auto">
            <div className="min-w-[820px]">
              <div className="grid grid-cols-[140px_1fr] text-[10px] font-bold text-slate-400">
                <div className="px-3 py-2">Worker</div>
                <div className="relative h-7">
                  {HOURS.map((h) => (
                    <span key={h} className="absolute top-2 -translate-x-1/2 tabular-nums" style={{ left: pct(h) }}>
                      {clock(h).replace(' ', '')}
                    </span>
                  ))}
                </div>
              </div>
              <Lane
                label={
                  <Link to="/admin/app-inbox" className="text-red-600 hover:underline">
                    Without a worker
                  </Link>
                }
                jobs={board.unassigned}
                unassigned
                onPick={setPicked}
              />
              {board.workers.map((w) => (
                <Lane
                  key={w.workerId}
                  label={
                    <span>
                      {w.name}
                      <span className="ml-1 text-[10px] font-medium text-slate-400">{w.company === 'Both' ? 'shared' : w.company}</span>
                    </span>
                  }
                  jobs={w.jobs}
                  muted={w.off}
                  onPick={setPicked}
                />
              ))}
              {board.workers.length === 0 && <div className="px-3 py-6 text-xs text-slate-400 border-t border-slate-100 dark:border-slate-800">No workers or jobs on this day.</div>}
            </div>
          </div>
          <div className="flex flex-wrap gap-3 text-[10px] text-slate-500">
            <span>
              <span className="inline-block h-2.5 w-2.5 rounded bg-amber-500/40 align-middle mr-1" />
              CleanCruisers, not started
            </span>
            <span>
              <span className="inline-block h-2.5 w-2.5 rounded bg-blue-500/40 align-middle mr-1" />
              On the way / cleaning
            </span>
            <span>
              <span className="inline-block h-2.5 w-2.5 rounded bg-emerald-500/40 align-middle mr-1" />
              Done
            </span>
            <span>
              <span className="inline-block h-2.5 w-2.5 rounded bg-violet-500/40 align-middle mr-1" />
              SofaShine
            </span>
            <span>
              <span className="inline-block h-2.5 w-2.5 rounded ring-2 ring-red-500 align-middle mr-1" />
              Late: not started {`>`} grace time after the slot
            </span>
          </div>

          {picked && (
            <div className="glass-card p-5 space-y-3" role="region" aria-label={`Message for ${picked.ref}`}>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                  Message {picked.customerName || 'the customer'} · <span className="font-mono">{picked.ref}</span> · {clock(picked.start)}
                </h3>
                <button onClick={() => setPicked(null)} className="ml-auto text-slate-400" aria-label="Close">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <MessageComposer
                key={picked.jobId}
                kinds={['late', 'general', 'rain']}
                values={valuesFor({ ref: picked.ref ?? '', name: picked.customerName, date: board.date, start: picked.start })}
                send={(text) => api.post(`/app-admin/bookings/${picked.ref}/message`, { text })}
                onDone={() => {
                  setNotice(`Message sent for ${picked.ref}.`);
                  setPicked(null);
                }}
                onCancel={() => setPicked(null)}
              />
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Rain */}
            <div className="glass-card p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <CloudRain className="h-4 w-4 text-blue-500" /> Rain
              </h3>
              <p className="text-xs text-slate-500">
                Confirmed app bookings in open parking. Each one picked gets the next free time, the rain credit (App rules) and the choice to keep the wash if
                the car is under a roof. Bookings in basement or stilt parking aren’t listed.
              </p>
              {board.rainCandidates.length === 0 ? (
                <div className="text-xs text-slate-400">No confirmed bookings in open parking on this day.</div>
              ) : (
                <>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                    {board.rainCandidates.map((j) => (
                      <label key={j.jobId} className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          aria-label={`Move ${j.ref} at ${clock(j.start)} (rain)`}
                          checked={rainPick.has(j.ref!)}
                          onChange={() => toggleRain(j.ref!)}
                          className="h-4 w-4"
                        />
                        <span className="font-mono font-bold">{j.ref}</span>
                        <span className="text-slate-500">
                          {clock(j.start)} · {j.area || 'area not given'}
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setRainPick(new Set(board.rainCandidates.map((j) => j.ref!)))}
                      className="text-xs font-semibold text-secondary"
                    >
                      Pick all
                    </button>
                    {!rainSure ? (
                      <button
                        disabled={rainPick.size === 0}
                        onClick={() => setRainSure(true)}
                        className="ml-auto rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        Offer new times ({rainPick.size})
                      </button>
                    ) : (
                      <span className="ml-auto flex items-center gap-2">
                        <span className="text-xs font-semibold">Move {rainPick.size} and give rain credit?</span>
                        <button disabled={busy} onClick={sendRain} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                          Yes, send
                        </button>
                        <button disabled={busy} onClick={() => setRainSure(false)} className="text-xs font-semibold text-slate-500">
                          Back
                        </button>
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* End of day */}
            <div className="glass-card p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-800 dark:text-white">End of day: app bookings</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>Done: <b>{eod!.completed}</b></div>
                <div>Customer not there: <b>{eod!.missed}</b></div>
                <div>Cash collected: <b>{rupees(eod!.cash)}</b></div>
                <div>UPI collected: <b>{rupees(eod!.upi)}</b></div>
                <div>Next day confirmed: <b>{eod!.tomorrowConfirmed}</b></div>
                <div>Next day still waiting: <b className={eod!.tomorrowWaiting ? 'text-red-600' : ''}>{eod!.tomorrowWaiting}</b></div>
              </div>
              {eod!.unpaid.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-xs font-bold text-red-600">Done but not marked paid</div>
                  {eod!.unpaid.map((j) => (
                    <div key={j.jobId} className="flex items-center gap-3 text-xs">
                      <span className="font-mono font-bold">{j.ref}</span>
                      <span className="text-slate-500">{j.area}</span>
                      <span className="ml-auto font-semibold">{rupees(j.total ?? 0)}</span>
                    </div>
                  ))}
                  <Link to="/admin/payments" className="text-xs font-semibold text-secondary">
                    Record payments in Payment Collection
                  </Link>
                </div>
              ) : (
                <div className="text-xs text-emerald-600 font-semibold">
                  {eod!.completed ? 'Every app job done on this day is marked paid.' : 'No app jobs done on this day yet.'}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default AdminAppDay;
