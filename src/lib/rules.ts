// Plan rules from the brief, as plain code: weekly targets, anchors, the week check, and the
// suggestions it makes. Nothing here changes the plan; a suggestion carries the change, and
// it's applied only when accepted ("it suggests a fix rather than reshuffling silently").
import type { ActivityType, IsoDate, Phase, Session, SessionSteps, SportBucket, Workout } from '../data/types';
import { addDays, mondayOf, weekdayLong } from './dates';
import { stepsLoad } from './load';
import { sessionMinutes } from './plan';
import { hardCapFor } from './season';

export const BUCKETS: SportBucket[] = ['swim', 'bike', 'run', 'strength'];

type Hours = Record<SportBucket, number>;

const zeroHours = (): Hours => ({ swim: 0, bike: 0, run: 0, strength: 0 });

/** Hard: a hard class, or a tempo, interval or test session. */
export function isHard(session: Session, activity: ActivityType | undefined): boolean {
  if (session.sessionType === 'rest') return false;
  return !!activity?.isHard || ['tempo', 'intervals', 'test'].includes(session.sessionType);
}

/**
 * Minutes a session counts for each sport. A class counts by its credit profile; any other
 * session counts for its own sport, by the workout's real duration once there is one.
 */
export function creditedMinutes(
  session: Session,
  activity: ActivityType | undefined,
  workout?: Workout,
): Partial<Record<SportBucket, number>> {
  if (!activity || session.sessionType === 'rest') return {};
  if (activity.creditMinutes) return activity.creditMinutes;
  if (!activity.sportBucket) return {};
  return { [activity.sportBucket]: workout ? workout.durationMin : sessionMinutes(session, activity) };
}

export function inWeek(date: IsoDate, monday: IsoDate): boolean {
  return date >= monday && date <= addDays(monday, 6);
}

export interface WeekTargets {
  hours: Hours;
  hardCap: number;
  restDays: number;
}

/**
 * The week's targets. Each sport's target is its hours in the week as first planned (the generated
 * sessions before any change). The hard-session cap is the season's for that week; outside the
 * season it's the phase's, or the number of hard sessions first planned, or none without a plan.
 */
export function weekTargets(
  monday: IsoDate,
  original: Session[],
  activityTypes: Record<string, ActivityType>,
  phase: Phase | undefined,
): WeekTargets {
  const hours = zeroHours();
  let hard = 0;
  const planned = original.filter((o) => inWeek(o.date, monday));
  for (const s of planned) {
    const activity = activityTypes[s.activityTypeId];
    for (const [b, min] of Object.entries(creditedMinutes(s, activity))) hours[b as SportBucket] += (min ?? 0) / 60;
    if (isHard(s, activity)) hard++;
  }
  return {
    hours,
    hardCap: hardCapFor(monday) ?? phase?.weeklyTargets.hardSessionCap ?? (planned.length ? hard : Infinity),
    restDays: phase?.weeklyTargets.restDays ?? 1,
  };
}

export interface WeekTally {
  /** Hours done per sport, including extra workouts. */
  done: Hours;
  /** Done plus what's still planned. */
  projected: Hours;
  /** Hard sessions done. */
  hardDone: number;
  /** Hard sessions done or still planned. */
  hardTotal: number;
  restDays: number;
}

/** What's done and still planned this week. Skipped sessions count for nothing. */
export function tallyWeek(
  monday: IsoDate,
  sessions: Session[],
  workouts: Workout[],
  activityTypes: Record<string, ActivityType>,
  today: IsoDate,
): WeekTally {
  const done = zeroHours();
  const projected = zeroHours();
  let hardDone = 0;
  let hardTotal = 0;
  const week = sessions.filter((s) => inWeek(s.date, monday));
  const byWorkout = new Map(workouts.filter((w) => w.matchedSessionId).map((w) => [w.matchedSessionId, w]));
  for (const s of week) {
    if (s.status === 'skipped') continue;
    // A planned session in the past that wasn't done won't happen now.
    if (s.status !== 'done' && s.date < today) continue;
    const activity = activityTypes[s.activityTypeId];
    const credit = creditedMinutes(s, activity, byWorkout.get(s.id));
    for (const [b, min] of Object.entries(credit)) {
      projected[b as SportBucket] += (min ?? 0) / 60;
      if (s.status === 'done') done[b as SportBucket] += (min ?? 0) / 60;
    }
    if (isHard(s, activity)) {
      hardTotal++;
      if (s.status === 'done') hardDone++;
    }
  }
  for (const w of workouts.filter((x) => !x.matchedSessionId && x.sport && inWeek(x.date, monday))) {
    done[w.sport as SportBucket] += w.durationMin / 60;
    projected[w.sport as SportBucket] += w.durationMin / 60;
  }
  const restDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) =>
    week.filter((s) => s.date === d && s.status !== 'skipped').every((s) => s.sessionType === 'rest'),
  ).length;
  return { done, projected, hardDone, hardTotal, restDays };
}

// ---------------------------------------------------------------- suggestions

/** Fields a suggestion may change on one session. */
export type SessionPatch = Partial<
  Pick<
    Session,
    'date' | 'activityTypeId' | 'sessionType' | 'title' | 'purpose' | 'steps' | 'load' | 'isAnchor' | 'status'
  >
>;

export interface Suggestion {
  /** Stable for the same situation, so a dismissed suggestion stays dismissed. */
  id: string;
  text: string;
  /** The fix, when there is one. */
  accept?: { label: string; sessionId: string; patch: SessionPatch };
  dismissLabel: string;
}

const SPORT_WORD: Record<SportBucket, string> = { swim: 'swim', bike: 'ride', run: 'run', strength: 'strength session' };
const SPORT_NAME: Record<SportBucket, string> = { swim: 'Swim', bike: 'Bike', run: 'Run', strength: 'Strength' };

/** The same length at an easy effort: a warm-up, a steady easy block and a cool-down. */
export function easySteps(minutes: number): SessionSteps {
  const total = Math.max(1, Math.round(minutes));
  const blocks: SessionSteps['blocks'] =
    total >= 30
      ? [
          { part: 'warmup', durationMin: 10, effort: 3 },
          { part: 'main', durationMin: total - 20, effort: 4 },
          { part: 'cooldown', durationMin: 10, effort: 3 },
        ]
      : [{ part: 'main', durationMin: total, effort: 4 }];
  const main = blocks.find((b) => b.part === 'main')!.durationMin;
  return { mainLabel: `${main} min easy`, blocks };
}

/** Changes a hard session into an easy one of the same sport and length. */
export function easePatch(session: Session, activity: ActivityType): SessionPatch {
  const steps = easySteps(sessionMinutes(session, activity));
  const sport = activity.sportBucket ?? 'run';
  return {
    sessionType: 'easy',
    title: `Easy ${SPORT_WORD[sport]}`,
    purpose: 'Keeps the volume while you recover from the hard days around it.',
    steps,
    load: stepsLoad(steps),
  };
}

/** Flexible: not an anchor, not a class, still to do. Only these are changed by suggestions. */
function flexible(s: Session, today: IsoDate): boolean {
  return !s.isAnchor && s.sessionType !== 'class' && s.sessionType !== 'rest' && s.date >= today &&
    (s.status === 'planned' || s.status === 'suggested');
}

function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Where a skipped anchor can be made up: the first flexible, easy session after it this week. */
export function makeUpSlot(
  anchor: Session,
  week: Session[],
  today: IsoDate,
  activityTypes: Record<string, ActivityType>,
): Session | undefined {
  return week
    .filter((x) => x.id !== anchor.id && x.date > anchor.date && x.date >= today && flexible(x, today))
    .filter((x) => !isHard(x, activityTypes[x.activityTypeId]))
    .sort((x, y) => x.date.localeCompare(y.date))[0];
}

/** The fields that move an anchor's content into a make-up slot. */
export function makeUpPatch(anchor: Session): SessionPatch {
  return {
    activityTypeId: anchor.activityTypeId,
    sessionType: anchor.sessionType,
    title: anchor.title,
    purpose: anchor.purpose,
    steps: anchor.steps,
    load: anchor.load,
    isAnchor: true,
  };
}

/**
 * A hard class counts as the week's hard session, so adding one offers to make the planned hard
 * session easy, if it's still to do. Null when there's nothing to ease.
 */
export function easeOffer(
  added: Session,
  sessions: Session[],
  activityTypes: Record<string, ActivityType>,
  today: IsoDate,
): { sessionId: string; label: string; patch: SessionPatch } | null {
  if (added.sessionType !== 'class' || !isHard(added, activityTypes[added.activityTypeId])) return null;
  const monday = mondayOf(added.date);
  const hard = sessions
    .filter((s) => inWeek(s.date, monday) && flexible(s, today) && isHard(s, activityTypes[s.activityTypeId]))
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const activity = hard && activityTypes[hard.activityTypeId];
  if (!activity?.sportBucket) return null;
  return {
    sessionId: hard.id,
    label: `Make ${weekdayLong(hard.date)}’s ${SPORT_WORD[activity.sportBucket]} easy`,
    patch: easePatch(hard, activity),
  };
}

export interface WeekCheckInput {
  monday: IsoDate;
  today: IsoDate;
  /** This week's sessions, plus the two weeks before it for the missed-sessions pattern. */
  sessions: Session[];
  original: Session[];
  workouts: Workout[];
  activityTypes: Record<string, ActivityType>;
  phase: Phase | undefined;
}

/**
 * The week check (brief): are each sport's hours roughly met, are two hard sessions back to
 * back, is the hard-session cap kept, is there a rest day, was an anchor skipped, and has a
 * sport been mostly missed for two weeks. Returns suggestions, most important first.
 */
export function checkWeek(input: WeekCheckInput): Suggestion[] {
  const { monday, today, sessions, activityTypes } = input;
  const sunday = addDays(monday, 6);
  if (sunday < today) return []; // A finished week has nothing left to fix.
  const week = sessions.filter((s) => inWeek(s.date, monday));
  const targets = weekTargets(monday, input.original, activityTypes, input.phase);
  const tally = tallyWeek(monday, sessions, input.workouts, activityTypes, today);
  const active = (s: Session) => s.status !== 'skipped' && (s.status === 'done' || s.date >= today);
  const hardOn = (d: IsoDate) =>
    week.filter((s) => s.date === d && active(s) && isHard(s, activityTypes[s.activityTypeId]));
  const out: Suggestion[] = [];

  // 1. Ease a hard flexible session: back-to-back hard days, a class that already covered
  //    the sport, or one hard session over the cap. Anchors are never eased.
  for (const s of week.filter((x) => flexible(x, today)).sort((a, b) => a.date.localeCompare(b.date))) {
    const activity = activityTypes[s.activityTypeId];
    if (!activity?.sportBucket || !isHard(s, activity)) continue;
    const sport = activity.sportBucket;
    const reasons: string[] = [];

    const streak: Session[] = [];
    for (let d = addDays(s.date, -1); hardOn(d).length > 0; d = addDays(d, -1)) streak.unshift(...hardOn(d));
    if (streak.length > 0) {
      const past = streak.every((x) => x.status === 'done');
      const names = streak.map((x) => x.title);
      reasons.push(
        streak.length === 1
          ? `${names[0]} the day before ${past ? 'was' : 'is'} hard`
          : `${joinNames(names)} ${past ? 'were' : 'are'} ${streak.length === 2 ? 'both ' : 'all '}hard`,
      );
    }
    const coveringClass = week.find(
      (c) =>
        c.date < s.date &&
        active(c) &&
        c.sessionType === 'class' &&
        activityTypes[c.activityTypeId]?.isHard &&
        (activityTypes[c.activityTypeId]?.creditMinutes?.[sport] ?? 0) > 0,
    );
    if (coveringClass) {
      reasons.push(`${coveringClass.title} ${coveringClass.status === 'done' ? 'covered' : 'covers'} your ${sport} intervals`);
    }
    if (tally.hardTotal > targets.hardCap) {
      reasons.push(`that’s ${tally.hardTotal} hard sessions against a cap of ${targets.hardCap}`);
    }
    if (reasons.length === 0) continue;
    out.push({
      id: `ease:${s.id}`,
      text: `${sentence(reasons.join(', and '))}. Make ${weekdayLong(s.date)} an easy ${SPORT_WORD[sport]}?`,
      accept: { label: 'Make it easy', sessionId: s.id, patch: easePatch(s, activity) },
      dismissLabel: `Keep ${s.sessionType}`,
    });
  }

  // 2. A skipped anchor gets a make-up slot: the first flexible, easy-going session left this week.
  for (const a of week.filter((x) => x.isAnchor && x.status === 'skipped')) {
    const slot = makeUpSlot(a, week, today, activityTypes);
    if (!slot) {
      out.push({
        id: `anchor:${a.id}`,
        text: `You skipped ${weekdayLong(a.date)}’s ${a.title}, and there’s no free slot left this week to make it up.`,
        dismissLabel: 'Got it',
      });
      continue;
    }
    out.push({
      id: `anchor:${a.id}:${slot.id}`,
      text: `You skipped ${weekdayLong(a.date)}’s ${a.title}. Swap it in for ${weekdayLong(slot.date)}’s ${slot.title}?`,
      accept: {
        label: 'Swap it in',
        sessionId: slot.id,
        patch: makeUpPatch(a),
      },
      dismissLabel: 'Leave it',
    });
  }

  // 3. Hard-session cap, when no flexible session is left to ease.
  if (tally.hardTotal > targets.hardCap && !out.some((x) => x.id.startsWith('ease:'))) {
    out.push({
      id: `cap:${monday}:${tally.hardTotal}`,
      text: `This week has ${tally.hardTotal} hard sessions against a cap of ${targets.hardCap}. Keep the rest of the week easy.`,
      dismissLabel: 'Got it',
    });
  }

  // 4. Each sport's hours roughly met: flag a sport set to finish under 80% of its target.
  for (const b of BUCKETS) {
    const target = targets.hours[b];
    if (target <= 0 || tally.projected[b] >= target * 0.8) continue;
    out.push({
      id: `hours:${monday}:${b}:${tally.projected[b].toFixed(1)}`,
      text: `${SPORT_NAME[b]} is set for ${tally.projected[b].toFixed(1)} of ${target.toFixed(1)} hours this week.`,
      dismissLabel: 'Got it',
    });
  }

  // 5. At least the phase's rest days.
  if (tally.restDays < targets.restDays) {
    out.push({
      id: `rest:${monday}:${tally.restDays}`,
      text:
        targets.restDays === 1
          ? 'This week has no rest day. Keep one day free to recover.'
          : `This week has ${tally.restDays} rest days against ${targets.restDays}.`,
      dismissLabel: 'Got it',
    });
  }

  // 6. A pattern, not a single miss: most of a sport's sessions missed over the last two weeks.
  const windowStart = addDays(today, -14);
  for (const b of BUCKETS) {
    const past = sessions.filter(
      (s) =>
        s.date >= windowStart &&
        s.date < today &&
        s.sessionType !== 'class' &&
        activityTypes[s.activityTypeId]?.sportBucket === b,
    );
    const missed = past.filter((s) => s.status !== 'done');
    if (past.length >= 3 && missed.length / past.length > 0.5) {
      out.push({
        id: `pattern:${monday}:${b}`,
        text: `You’ve missed ${missed.length} of ${past.length} ${b === 'strength' ? 'strength sessions' : `${SPORT_WORD[b]}s`} in the last two weeks. If that keeps up, lower the ${b} target for the rest of the phase.`,
        dismissLabel: 'Got it',
      });
    }
  }

  return out;
}
