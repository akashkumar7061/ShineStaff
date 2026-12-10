// Worker-hours planner (parity spec H3, H5). Pure functions: the caller loads
// one day's workers and jobs (see ../services/day.ts) and asks whether a job
// fits. Ported from the app's FakeApi (`_plan`, `_lunchFits`), which is the
// reference: both must give the same answers.
//
// A job holds a worker from `travel` minutes before its start until `buffer`
// minutes after it ends. Every worker needs a free lunch break inside
// [lunchFrom, lunchTo]; a job covering that window can instead pause for
// lunch, so it ends lunchMinutes later.

export interface PlanSettings {
  firstArrival: number;
  close: number;
  travelMinutes: number;
  bufferMinutes: number;
  lunchMinutes: number;
  lunchFrom: number;
  lunchTo: number;
}

export type Interval = [number, number];

export interface PlanWorker {
  id: string;
  name?: string;
  detailing: boolean;
}

/** A job that still needs a worker: requests on hold, open offers, jobs to reassign. */
export interface FloatingJob {
  ref: string;
  start: number;
  duration: number;
  detailing: boolean;
}

export interface DayLoad {
  /** Workers who can take CleanCruisers jobs that day (weekly off and leave removed). */
  workers: PlanWorker[];
  /** Time already given to each worker: assigned jobs of both companies. */
  fixed: Map<string, Interval[]>;
  floating: FloatingJob[];
}

export interface PlanResult {
  worker: Map<string, string>;
  paused: Set<string>;
}

export const interval = (s: PlanSettings, start: number, duration: number): Interval => [
  start - s.travelMinutes,
  start + duration + s.bufferMinutes,
];

export const overlaps = (a: Interval, b: Interval): boolean => a[0] < b[1] && b[0] < a[1];

export const lunchFits = (s: PlanSettings, busy: Interval[]): boolean => {
  const starts = new Set<number>([s.lunchFrom, ...busy.map((b) => b[1])]);
  for (const t of starts) {
    if (t < s.lunchFrom || t + s.lunchMinutes > s.lunchTo) continue;
    const lunch: Interval = [t, t + s.lunchMinutes];
    if (busy.every((b) => !overlaps(b, lunch))) return true;
  }
  return false;
};

/**
 * Places every floating job plus [candidate] on a worker, earliest first,
 * least busy worker first. Returns null when something doesn't fit.
 */
export const plan = (
  s: PlanSettings,
  load: DayLoad,
  candidate?: FloatingJob,
  /** Jobs that must go to a given worker (the admin picked one). */
  pinned?: Map<string, string>
): PlanResult | null => {
  if (candidate && (candidate.start < s.firstArrival || candidate.start + candidate.duration > s.close)) {
    return null;
  }
  const busy = new Map<string, Interval[]>();
  for (const w of load.workers) busy.set(w.id, [...(load.fixed.get(w.id) ?? [])]);
  const todo = [...load.floating, ...(candidate ? [candidate] : [])].sort((a, b) => a.start - b.start);
  const placed = new Map<string, string>();
  const paused = new Set<string>();
  for (const j of todo) {
    const slot = interval(s, j.start, j.duration);
    const coversLunch = j.start < s.lunchTo && j.start + j.duration > s.lunchFrom;
    const pausedSlot = interval(s, j.start, j.duration + s.lunchMinutes);
    const canPause = coversLunch && j.start + j.duration + s.lunchMinutes <= s.close;
    // Stable sort: equal load keeps the workers' own order.
    const workers = load.workers
      .filter((w) => (!j.detailing || w.detailing) && (!pinned?.has(j.ref) || pinned.get(j.ref) === w.id))
      .map((w, i) => ({ w, i }))
      .sort((a, b) => busy.get(a.w.id)!.length - busy.get(b.w.id)!.length || a.i - b.i)
      .map((x) => x.w);
    let chosen: string | null = null;
    let pause = false;
    for (const w of workers) {
      const b = busy.get(w.id)!;
      if (!b.some((x) => overlaps(x, slot)) && lunchFits(s, [...b, slot])) {
        chosen = w.id;
        break;
      }
      if (canPause && !b.some((x) => overlaps(x, pausedSlot))) {
        chosen = w.id;
        pause = true;
        break;
      }
    }
    if (chosen === null) return null;
    busy.get(chosen)!.push(pause ? pausedSlot : slot);
    placed.set(j.ref, chosen);
    if (pause) paused.add(j.ref);
  }
  return { worker: placed, paused };
};

export const NEW_REF = '_new';

/** Whether a new job fits, and whether it would pause for lunch. */
export const fitInfo = (
  s: PlanSettings,
  load: DayLoad,
  start: number,
  duration: number,
  detailing: boolean
): { fits: boolean; paused: boolean } => {
  const p = plan(s, load, { ref: NEW_REF, start, duration, detailing });
  return { fits: p !== null, paused: p?.paused.has(NEW_REF) ?? false };
};

/** When the car is ready: service time plus a lunch pause if there is one. */
export const readyAt = (s: { lunchMinutes: number }, start: number, duration: number, paused: boolean): number =>
  start + duration + (paused ? s.lunchMinutes : 0);
