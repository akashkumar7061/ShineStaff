// Loads one day for the planner: which workers can take CleanCruisers jobs,
// the time already given to them (jobs of both companies, H5), and the jobs
// still waiting for a worker.

import Job from '../../models/Job';
import User from '../../models/User';
import Leave from '../../models/Leave';
import { IAppSettings } from '../models/AppSettings';
import { DayLoad, FloatingJob, Interval, interval, PlanSettings } from '../rules/planner';
import { addDays, ist, istDate, now, parseHhmm, parseStaffSlot, WEEKDAY_NAMES, weekdayOf } from '../time';
import { appState } from './common';

/** ShineStaff statuses in which an assigned job holds its worker's time. */
const HOLDS_WORKER = ['pending', 'accepted', 'on_the_way', 'started', 'rescheduled'];

export const DETAILING_SKILL = 'detailing';

export const planSettings = (s: IAppSettings): PlanSettings => ({
  firstArrival: s.firstArrival,
  close: s.close,
  travelMinutes: s.travelMinutes,
  bufferMinutes: s.bufferMinutes,
  lunchMinutes: s.lunchMinutes,
  lunchFrom: s.lunchFrom,
  lunchTo: s.lunchTo,
});

/** Workers who can do CleanCruisers jobs on [day]: active, not their weekly off, not on leave. */
export const workersOn = async (day: string): Promise<{ id: string; name: string; detailing: boolean }[]> => {
  const all = await User.find({ role: 'worker', status: 'active', company: { $in: ['CleanCruisers', 'Both'] } })
    .select('_id name weeklyHoliday skills')
    .sort({ createdAt: 1, _id: 1 })
    .lean();
  const dayName = WEEKDAY_NAMES[weekdayOf(day)];
  const leaves = await Leave.find({
    status: 'approved',
    startDate: { $lte: istDate(addDays(day, 2)) },
    endDate: { $gte: istDate(addDays(day, -2)) },
  }).lean();
  const onLeave = new Set(
    leaves.filter((l) => ist(l.startDate).key <= day && day <= ist(l.endDate).key).map((l) => String(l.workerId))
  );
  return all
    .filter((w) => w.weeklyHoliday !== dayName && !onLeave.has(String(w._id)))
    .map((w) => ({ id: String(w._id), name: w.name, detailing: (w.skills ?? []).includes(DETAILING_SKILL) }));
};

/**
 * The planner's view of [day]. [excludeJobId] leaves one job out (the job
 * being moved or confirmed is planned again as the candidate).
 */
export const loadDay = async (s: IAppSettings, day: string, excludeJobId?: string): Promise<DayLoad> => {
  const ps = planSettings(s);
  const workers = await workersOn(day);
  const fixed = new Map<string, Interval[]>();
  const floating: FloatingJob[] = [];
  const t = now();

  const assigned = await Job.find({ date: day, workerId: { $ne: null }, status: { $in: HOLDS_WORKER } })
    .select('_id workerId timeSlot source app status')
    .lean();
  for (const j of assigned) {
    if (String(j._id) === excludeJobId) continue;
    if (j.app?.needsReassign) continue;
    let iv: Interval;
    if (j.source === 'app' && j.app) {
      iv = interval(ps, j.app.startMinute, j.app.durationMinutes + (j.app.lunchPause ? s.lunchMinutes : 0));
    } else {
      // Jobs made in ShineStaff hold their whole time slot. No slot: the whole day.
      const slot = parseStaffSlot(j.timeSlot);
      iv = slot ? interval(ps, slot.start, slot.end - slot.start) : [0, 24 * 60];
    }
    const w = String(j.workerId);
    fixed.set(w, [...(fixed.get(w) ?? []), iv]);
  }

  const appJobs = await Job.find({
    source: 'app',
    $or: [{ date: day }, { 'app.offer.slot.date': day }],
  }).lean();
  for (const j of appJobs) {
    const id = String(j._id);
    if (id === excludeJobId || !j.app) continue;
    const a = j.app;
    const detailing = Boolean(a.detailing);
    const state = appState(j);
    if (state === 'rescheduleNeeded' && a.offer) {
      const start = parseHhmm(a.offer.slot?.start);
      if (a.offer.slot?.date === day && start !== null && new Date(a.offer.expiresAt) > t) {
        floating.push({ ref: a.ref, start, duration: a.durationMinutes, detailing });
      }
      continue;
    }
    if (j.date !== day) continue;
    if (state === 'confirmed' && a.needsReassign) {
      floating.push({ ref: a.ref, start: a.startMinute, duration: a.durationMinutes, detailing });
    } else if (state === 'requested' && a.holdUntil && new Date(a.holdUntil) > t) {
      floating.push({ ref: a.ref, start: a.startMinute, duration: a.durationMinutes, detailing });
    }
  }
  return { workers, fixed, floating };
};
