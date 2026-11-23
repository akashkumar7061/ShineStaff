// The App Day Board (parity spec G4 and G6): one day of work per worker,
// the bookings still without a worker, late starts, a rain action for
// bookings in open parking, and the end-of-day money summary.

import Job, { IJob } from '../../models/Job';
import Settings from '../../models/Settings';
import User from '../../models/User';
import Leave from '../../models/Leave';
import { AdminError } from '../errors';
import { AppCustomer } from '../models/customer';
import { readyAt } from '../rules/planner';
import { addDays, ist, istDate, isDateKey, now, parseStaffSlot, WEEKDAY_NAMES, weekdayOf } from '../time';
import { appState, AppState } from './common';
import { settings } from './bookings';
import { workersOn } from './day';
import { nextFreeSlots, rain } from './admin';

export interface BoardJob {
  jobId: string;
  ref: string | null; // app booking ref; null for jobs made in ShineStaff
  title: string;
  customerName: string; // app bookings: for message templates ({name})
  company: string;
  area: string;
  start: number; // minutes after midnight
  end: number;
  status: string; // ShineStaff status
  appStatus: AppState | null;
  late: boolean;
  covered: boolean | null; // app bookings: parking is basement/stilt/covered
  total: number | null;
  paid: boolean;
  method: 'cash' | 'upi' | null;
}

const ACTIVE = ['pending', 'accepted', 'on_the_way', 'started', 'rescheduled', 'completed', 'missed'];

/** "Basement Covered · P2", "Stilt Covered": the car is under a roof. */
export const isCovered = (parking: string | null | undefined): boolean =>
  /basement|stilt|covered/i.test(parking ?? '');

const toBoardJob = (
  j: IJob & { _id: unknown },
  lunch: number,
  today: string,
  nowMin: number,
  grace: number,
  names: Map<string, string>
): BoardJob => {
  const a = j.app;
  const slot = parseStaffSlot(j.timeSlot);
  const start = a ? a.startMinute : slot?.start ?? 0;
  const end = a ? readyAt({ lunchMinutes: lunch }, a.startMinute, a.durationMinutes, a.lunchPause) : slot?.end ?? start + 60;
  const notStarted = ['pending', 'accepted', 'on_the_way', 'rescheduled'].includes(j.status);
  return {
    jobId: String(j._id),
    ref: a?.ref ?? null,
    title: j.title,
    customerName: a ? names.get(a.phone) ?? '' : j.clientName ?? '',
    company: j.company,
    area: a?.address?.area ?? j.locationName ?? '',
    start,
    end,
    status: j.status,
    appStatus: a ? appState(j) : null,
    late: j.date === today && notStarted && Boolean(j.workerId) && nowMin > start + grace,
    covered: a ? isCovered(a.address?.parking) : null,
    total: a ? a.bill?.total ?? null : j.price ?? null,
    paid: j.paymentStatus === 'received',
    method: j.paymentMode === 'cash' ? 'cash' : j.paymentMode === 'upi_online' ? 'upi' : null,
  };
};

export const dayBoard = async (day: string) => {
  if (!isDateKey(day)) throw new AdminError('Pick a day');
  const s = await settings();
  const g = await Settings.findOne({ settingsId: 'global' }).select('lateTimeGraceMins').lean();
  const grace = g?.lateTimeGraceMins ?? 15;
  const t = ist(now());
  const sorted = (xs: BoardJob[]) => xs.sort((p, q) => p.start - q.start);

  const jobs = await Job.find({ date: day, status: { $in: [...ACTIVE, 'pending_reschedule', 'postponed'] } }).lean();
  const phones = [...new Set(jobs.map((j) => j.app?.phone).filter((p): p is string => Boolean(p)))];
  const customers = await AppCustomer.find({ phone: { $in: phones } }).select('phone name').lean();
  const names = new Map(customers.map((c) => [c.phone, c.name]));
  const board = jobs.map((j) => ({ raw: j, b: toBoardJob(j as never, s.lunchMinutes, t.key, t.minute, grace, names) }));

  // Workers: who works today (CleanCruisers and shared), plus anyone else with a job that day.
  const working = await workersOn(day);
  const workingIds = new Set(working.map((w) => w.id));
  const all = await User.find({ role: 'worker', status: 'active' }).select('_id name company weeklyHoliday').sort({ name: 1 }).lean();
  const dayName = WEEKDAY_NAMES[weekdayOf(day)];
  const leaves = await Leave.find({ status: 'approved', startDate: { $lte: istDate(addDays(day, 2)) }, endDate: { $gte: istDate(addDays(day, -2)) } }).lean();
  const onLeave = new Set(leaves.filter((l) => ist(l.startDate).key <= day && day <= ist(l.endDate).key).map((l) => String(l.workerId)));

  const workers = all
    .map((w) => {
      const id = String(w._id);
      const mine = sorted(board.filter((x) => String(x.raw.workerId ?? '') === id).map((x) => x.b));
      const off = onLeave.has(id) ? 'leave' : w.weeklyHoliday === dayName ? 'weekly off' : null;
      return { workerId: id, name: w.name, company: w.company, off, works: workingIds.has(id), jobs: mine };
    })
    .filter((w) => w.jobs.length > 0 || (w.company !== 'SofaShine' && (w.works || w.off)));

  const unassigned = sorted(
    board
      .filter((x) => x.raw.source === 'app' && !x.raw.workerId && ['requested', 'confirmed', 'rescheduleNeeded'].includes(x.b.appStatus ?? ''))
      .map((x) => x.b)
  );

  const appDone = board.filter((x) => x.raw.source === 'app' && x.raw.status === 'completed');
  const sum = (xs: typeof appDone) => xs.reduce((n, x) => n + (x.b.total ?? 0), 0);
  const tomorrow = addDays(day, 1);
  const tomorrowJobs = await Job.find({ source: 'app', date: tomorrow }).lean();

  return {
    date: day,
    workers,
    unassigned,
    late: board.filter((x) => x.b.late).map((x) => x.b),
    rainCandidates: sorted(
      board
        .filter((x) => x.raw.source === 'app' && x.b.appStatus === 'confirmed' && x.b.covered === false)
        .map((x) => x.b)
    ),
    endOfDay: {
      completed: appDone.length,
      unpaid: appDone.filter((x) => !x.b.paid).map((x) => x.b),
      cash: sum(appDone.filter((x) => x.b.paid && x.b.method === 'cash')),
      upi: sum(appDone.filter((x) => x.b.paid && x.b.method === 'upi')),
      missed: board.filter((x) => x.raw.source === 'app' && x.raw.status === 'missed').length,
      tomorrowWaiting: tomorrowJobs.filter((j) => appState(j) === 'requested' || (appState(j) === 'confirmed' && j.app?.needsReassign)).length,
      tomorrowConfirmed: tomorrowJobs.filter((j) => appState(j) === 'confirmed' && !j.app?.needsReassign).length,
    },
  };
};

/**
 * Rain (G4, J6): each chosen booking is offered the next free time, gets the
 * rain credit, and the customer can answer "covered parking, keep the wash".
 */
export const rainForDay = async (refs: string[], by = 'admin') => {
  const done: Array<{ ref: string; offered: string }> = [];
  const failed: Array<{ ref: string; reason: string }> = [];
  for (const ref of refs.slice(0, 50)) {
    try {
      const [slot] = await nextFreeSlots(ref, 1);
      if (!slot) throw new AdminError('No free time in the booking window');
      const start = Number(slot.start.slice(0, 2)) * 60 + Number(slot.start.slice(3, 5));
      await rain(ref, { date: slot.date, start }, by);
      done.push({ ref, offered: `${slot.date} ${slot.start}` });
    } catch (e) {
      failed.push({ ref, reason: e instanceof Error ? e.message : 'Failed' });
    }
  }
  return { done, failed };
};
