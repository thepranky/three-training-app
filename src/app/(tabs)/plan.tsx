import { Link } from 'expo-router';
import { Fragment, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { AppText, MonoLabel } from '../../components/AppText';
import { BlockCard } from '../../components/BlockCard';
import { DataNote, LoadState } from '../../components/DataNote';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { ProgressBar } from '../../components/ProgressBar';
import { Screen } from '../../components/Screen';
import { Segmented } from '../../components/Segmented';
import { Separated } from '../../components/Separator';
import type { PlanSnapshot } from '../../data/source';
import type { ActivityType, IsoDate, Phase, Session, Workout } from '../../data/types';
import { useClaudeChanges, usePlan, type PlanState } from '../../data/usePlan';
import { addDays, addMonths, formatDayMonth, formatMonthYear, mondayOf, monthName, toIsoDate, weekdayLetter } from '../../lib/dates';
import { formatDuration, formatGoalValue, goalMet, goalProgress } from '../../lib/format';
import {
  daysToRace,
  goalsFor,
  monthGrid,
  phaseOn,
  planDay,
  planWeek,
  seasonBar,
  sessionMinutes,
  statusLabel,
  unfilledBlock,
  unfilledMonth,
  weekOfPhase,
  type DayStatus,
  type PlanDay,
} from '../../lib/plan';
import { BUCKETS, tallyWeek, weekTargets } from '../../lib/rules';
import { extrasOn, healthTypeLabel, workoutCode } from '../../lib/workouts';
import { color, fontFamily, radius, space } from '../../theme';

type PlanView = 'week' | 'month';

// Plan (design canvas: "Plan, week view" and "Plan, month view").
export default function PlanScreen() {
  const today = toIsoDate(new Date());
  const [view, setView] = useState<PlanView>('week');
  const [monday, setMonday] = useState(() => mondayOf(today));
  const [month, setMonth] = useState(() => addMonths(today, 0));

  // The day the week view is about: today in this week, otherwise its Monday.
  const weekFocus = monday <= today && today <= addDays(monday, 6) ? today : monday;
  // The day the month view is about: today in this month, otherwise the 1st.
  const monthFocus = today.slice(0, 7) === month.slice(0, 7) ? today : month;

  const range = view === 'week' ? { from: monday, to: addDays(monday, 6) } : monthGrid(month);
  const state = usePlan(range.from, range.to);
  const phase = state.data ? phaseOn(view === 'week' ? weekFocus : monthFocus, state.data.phases) : undefined;

  const eyebrow = phase ? (
    <Separated
      items={view === 'week' ? [phase.name, `Week ${weekOfPhase(phase, monday)}`] : [phase.name]}
      variant="label"
      tone="muted"
    />
  ) : undefined;

  return (
    <Screen
      title="Plan"
      eyebrow={eyebrow}
      titleAccessory={
        <Segmented
          label="View"
          value={view}
          onChange={(v) => {
            setView(v);
            // Keep the two views on the same part of the season.
            if (v === 'month') setMonth(addMonths(weekFocus, 0));
            else setMonday(mondayOf(monthFocus));
          }}
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
        />
      }
    >
      <DataNote state={state} />
      {view === 'week' ? (
        <WeekView
          monday={monday}
          today={today}
          state={state}
          phase={phase}
          onMove={(weeks) => setMonday(addDays(monday, weeks * 7))}
        />
      ) : (
        <MonthView month={month} today={today} state={state} onMove={(months) => setMonth(addMonths(month, months))} />
      )}
    </Screen>
  );
}

function Stepper({ label, unit, onMove }: { label: string; unit: string; onMove: (by: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space[1] }}>
      <IconButton icon="back" label={`Previous ${unit}`} onPress={() => onMove(-1)} />
      <AppText accessibilityRole="header" accessibilityLiveRegion="polite">
        {label}
      </AppText>
      <IconButton icon="forward" label={`Next ${unit}`} onPress={() => onMove(1)} />
    </View>
  );
}

// ---------------------------------------------------------------- week

function WeekView({
  monday,
  today,
  state,
  phase,
  onMove,
}: {
  monday: IsoDate;
  today: IsoDate;
  state: PlanState;
  phase: Phase | undefined;
  onMove: (weeks: number) => void;
}) {
  const sunday = addDays(monday, 6);
  const data = state.data;
  const unfilled = data ? unfilledBlock(monday, data.original, today) : undefined;
  // A class I've already added to that week still shows, under the month's outline.
  const inWeek = (d: IsoDate) => d >= monday && d <= sunday;
  const empty = !data?.sessions.some((s) => inWeek(s.date)) && !data?.workouts.some((w) => inWeek(w.date));
  return (
    <>
      <Stepper label={`${formatDayMonth(monday)} to ${formatDayMonth(sunday)}`} unit="week" onMove={onMove} />
      {data && (unfilled ? <BlockCard block={unfilled} /> : <TargetsCard data={data} monday={monday} today={today} phase={phase} />)}
      {unfilled && empty ? null : state.data ? (
        <WeekList
          days={planWeek(monday, state.data.sessions, state.data.activityTypes, today)}
          sessions={state.data.sessions}
          activityTypes={state.data.activityTypes}
          workouts={state.data.workouts}
          today={today}
        />
      ) : (
        <LoadState state={state} />
      )}
      {state.data && <AddActivityButton date={weekFocus(monday, today)} />}
      <PreferencesLink />
      <ClaudeChangesLink />
    </>
  );
}

/** Hours done against target per sport, and hard sessions against the cap (canvas: "This week, done against target"). */
function TargetsCard({ data, monday, today, phase }: { data: PlanSnapshot; monday: IsoDate; today: IsoDate; phase: Phase | undefined }) {
  const targets = weekTargets(monday, data.original, data.activityTypes, phase);
  const tally = tallyWeek(monday, data.sessions, data.workouts, data.activityTypes, today);
  const cells = [
    ...BUCKETS.map((b) => ({ code: BUCKET_CODE[b], done: tally.done[b].toFixed(1), target: targets.hours[b].toFixed(1), name: `${BUCKET_NAME[b]} hours` })),
    { code: 'Hard', done: String(tally.hardDone), target: String(targets.hardCap), name: 'hard sessions' },
  ];
  // A week with nothing planned has only what was done.
  const planned = BUCKETS.some((b) => targets.hours[b] > 0);
  return (
    <GlassCard cornerRadius={radius.md} padding={14} contentStyle={{ gap: space[3] }} accessibilityLabel="This week">
      <AppText variant="caption" tone="muted">
        {planned ? 'Hours done, out of hours planned' : 'Hours done'}. Hard counts sessions.
      </AppText>
      <View style={{ flexDirection: 'row' }}>
        {cells.map((c, i) => (
          <View
            key={c.code}
            accessible
            accessibilityLabel={planned ? `${c.name}: ${c.done} of ${c.target}` : `${c.name}: ${c.done}`}
            style={{ flex: 1, minWidth: 0, paddingLeft: i === 0 ? 0 : 9, borderLeftWidth: i === 0 ? 0 : 1, borderLeftColor: color.rule }}
          >
            <MonoLabel small>{c.code}</MonoLabel>
            <AppText tabular style={{ marginTop: 4 }}>
              {c.done}
              {planned && (
                <AppText variant="caption" tone="muted" tabular>
                  {` /${c.target}`}
                </AppText>
              )}
            </AppText>
          </View>
        ))}
      </View>
    </GlassCard>
  );
}

/** The day Add activity starts on: today in this week, otherwise the week's Monday. */
function weekFocus(monday: IsoDate, today: IsoDate): IsoDate {
  return monday <= today && today <= addDays(monday, 6) ? today : monday;
}

/** Opens the file each new month is built from. */
function PreferencesLink() {
  return (
    <Link href="/preferences" asChild>
      <Pressable accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
        <AppText variant="small" tone="muted">
          Training preferences
        </AppText>
      </Pressable>
    </Link>
  );
}

/** Opens what Claude changed lately, for undo. Only there when there's something to undo. */
function ClaudeChangesLink() {
  const { data } = useClaudeChanges();
  const count = data?.filter((c) => !c.undone).length ?? 0;
  if (!count) return null;
  return (
    <Link href="/changes" asChild>
      <Pressable accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
        <AppText variant="small" tone="muted">
          {count === 1 ? '1 change by Claude' : `${count} changes by Claude`}
        </AppText>
      </Pressable>
    </Link>
  );
}

/** Canvas: a glass pill under the week, "+ Add activity". */
function AddActivityButton({ date }: { date: IsoDate }) {
  return (
    <Link href={{ pathname: '/add', params: { date } }} asChild>
      <Pressable accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
        <GlassCard cornerRadius={radius.pill} padding={0}>
          <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2] }}>
            <Svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke={color.ink} strokeWidth={1.5} aria-hidden>
              <Path d="M7 1v12M1 7h12" />
            </Svg>
            <AppText>Add activity</AppText>
          </View>
        </GlassCard>
      </Pressable>
    </Link>
  );
}

const BUCKET_CODE = { swim: 'SWM', bike: 'BKE', run: 'RUN', strength: 'STR' } as const;
const BUCKET_NAME = { swim: 'Swim', bike: 'Bike', run: 'Run', strength: 'Strength' } as const;

function WeekList({
  days,
  sessions,
  activityTypes,
  workouts,
  today,
}: {
  days: PlanDay[];
  sessions: Session[];
  activityTypes: Record<string, ActivityType>;
  workouts: Workout[];
  today: IsoDate;
}) {
  return (
    <GlassCard cornerRadius={radius.lg} padding={0} contentStyle={{ paddingHorizontal: space[4], paddingVertical: 6 }}>
      {days.map((d, i) => (
        <Fragment key={d.date}>
          {/* Today's row is lifted a little, so it needs no line above or below it. */}
          <DayRow
            day={d}
            isToday={d.date === today}
            line={i > 0 && d.date !== today && days[i - 1].date !== today}
          />
          {sessions
            .filter((x) => x.date === d.date && x.id !== d.session?.id && x.sessionType !== 'rest')
            .map((x) => {
              const activity = activityTypes[x.activityTypeId];
              const note = x.status === 'skipped' ? 'Skipped' : x.status === 'suggested' ? 'Suggested' : undefined;
              return (
                <SubRow
                  key={x.id}
                  href={{ pathname: '/session/[id]', params: { id: x.id } }}
                  code={activity?.code ?? ''}
                  title={x.title}
                  minutes={sessionMinutes(x, activity)}
                  note={note}
                  label={[d.weekday, d.dayOfMonth, 'also', activity?.code, x.title, note].filter(Boolean).join(', ')}
                />
              );
            })}
          {extrasOn(d.date, workouts).map((w) => (
            <SubRow
              key={w.id}
              href={{ pathname: '/workout/[id]', params: { id: w.id } }}
              code={workoutCode(w.sport)}
              title={healthTypeLabel(w.healthkitType)}
              minutes={w.durationMin}
              note="Extra"
              label={`Extra workout, ${workoutCode(w.sport)}, ${healthTypeLabel(w.healthkitType)}, ${formatDuration(w.durationMin)}`}
            />
          ))}
        </Fragment>
      ))}
    </GlassCard>
  );
}

/** A second row under a day: another session that day, or an Apple Health workout that matched none. */
function SubRow({
  href,
  code,
  title,
  minutes,
  note,
  label,
}: {
  href: { pathname: '/session/[id]' | '/workout/[id]'; params: { id: string } };
  code: string;
  title: string;
  minutes: number;
  note?: string;
  label: string;
}) {
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="button" accessibilityLabel={label}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            paddingVertical: 14,
            minHeight: 64,
            borderTopWidth: 1,
            borderTopColor: color.hairline,
          }}
        >
          <View style={{ width: 40 }} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <MonoLabel small>{code}</MonoLabel>
            <AppText numberOfLines={1} style={{ marginTop: 3 }}>
              {title}
            </AppText>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            {minutes > 0 && (
              <AppText variant="small" tone="muted" tabular>
                {formatDuration(minutes)}
              </AppText>
            )}
            {note && (
              <AppText variant="caption" tone="muted" style={{ marginTop: 4 }}>
                {note}
              </AppText>
            )}
          </View>
        </View>
      </Pressable>
    </Link>
  );
}

// Only the exceptions get a word: done, today and planned are the normal course of a week.
const SHOWN_STATUS = new Set<DayStatus>(['suggested', 'skipped']);

function DayRow({ day, isToday, line }: { day: PlanDay; isToday: boolean; line: boolean }) {
  const status = SHOWN_STATUS.has(day.status) ? statusLabel(day.status) : '';
  const row = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 14,
        minHeight: 64,
        borderTopWidth: line ? 1 : 0,
        borderTopColor: color.hairline,
        opacity: day.status === 'rest' ? 0.5 : 1,
        ...(isToday && {
          backgroundColor: color.glassFill,
          borderRadius: radius.md - 6,
          marginHorizontal: -10,
          paddingHorizontal: 10,
        }),
      }}
    >
      <View style={{ width: 40 }}>
        <MonoLabel small>{day.weekday}</MonoLabel>
        <AppText style={{ fontSize: 20, fontFamily: fontFamily.sans[300], marginTop: 2 }} variant="heading" tabular>
          {day.dayOfMonth}
        </AppText>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <MonoLabel small>{day.code}</MonoLabel>
          {day.isKey && (
            <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill, borderWidth: 1, borderColor: color.inkMuted }}>
              <MonoLabel small tone="ink">
                Key
              </MonoLabel>
            </View>
          )}
        </View>
        <AppText numberOfLines={1} style={{ marginTop: 3 }}>
          {day.title}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {day.minutes > 0 && (
          <AppText variant="small" tone="muted" tabular>
            {formatDuration(day.minutes)}
          </AppText>
        )}
        {status !== '' && (
          <AppText variant="caption" tone="muted" style={{ marginTop: 4 }}>
            {status}
          </AppText>
        )}
      </View>
    </View>
  );
  if (!day.session) return row;
  return (
    <Link href={{ pathname: '/session/[id]', params: { id: day.session.id } }} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[isToday ? 'Today' : '', day.weekday, day.dayOfMonth, day.code, day.title, day.minutes ? formatDuration(day.minutes) : '', day.isKey ? 'key session' : '', statusLabel(day.status) === 'Today' ? '' : statusLabel(day.status)]
          .filter(Boolean)
          .join(', ')}
      >
        {row}
      </Pressable>
    </Link>
  );
}

// ---------------------------------------------------------------- month

function MonthView({ month, today, state, onMove }: { month: IsoDate; today: IsoDate; state: PlanState; onMove: (months: number) => void }) {
  const data = state.data;
  const unfilled = data ? unfilledMonth(month, data.original, today) : undefined;
  return (
    <>
      {data && <SeasonCard data={data} today={today} />}
      <Stepper label={formatMonthYear(month)} unit="month" onMove={onMove} />
      {data ? (
        <>
          <Calendar month={month} today={today} data={data} />
          {unfilled && <BlockCard block={unfilled} />}
          <GoalsCard month={month} data={data} />
        </>
      ) : (
        <LoadState state={state} />
      )}
    </>
  );
}

function SeasonCard({ data, today }: { data: PlanSnapshot; today: IsoDate }) {
  const segments = seasonBar(data.phases, today);
  if (segments.length === 0) return null;
  const current = segments.find((s) => s.current);
  return (
    <GlassCard padding={space[4]} cornerRadius={radius.md} contentStyle={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <MonoLabel small>Season</MonoLabel>
        {data.race && <MonoLabel small>{daysToRace(data.race, today)} days left</MonoLabel>}
      </View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Season phases: ${segments.map((s) => s.name).join(', ')}${current ? `. Now in ${current.name}` : ''}`}
        style={{ gap: 10 }}
      >
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {segments.map((s) => (
            <View key={s.name} style={{ flexGrow: s.days, flexBasis: 0, height: 6, borderRadius: radius.pill, backgroundColor: s.current ? color.fillSolid : color.track }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {segments.map((s) => (
            <View key={s.name} style={{ flexGrow: s.days, flexBasis: 0 }}>
              <MonoLabel small tone={s.current ? 'ink' : 'muted'} numberOfLines={1}>
                {s.short}
              </MonoLabel>
            </View>
          ))}
        </View>
      </View>
    </GlassCard>
  );
}

function Calendar({ month, today, data }: { month: IsoDate; today: IsoDate; data: PlanSnapshot }) {
  const { dates } = monthGrid(month);
  const weeks = Array.from({ length: dates.length / 7 }, (_, w) => dates.slice(w * 7, w * 7 + 7));
  return (
    <GlassCard padding={14} contentStyle={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: 4, marginBottom: 4 }} aria-hidden>
        {weeks[0].map((d) => (
          <View key={d} style={{ flex: 1, alignItems: 'center' }}>
            <MonoLabel small tone="quiet">
              {weekdayLetter(d)}
            </MonoLabel>
          </View>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]} style={{ flexDirection: 'row', gap: 4 }}>
          {week.map((d) => (
            <CalendarCell
              key={d}
              day={planDay(d, data.sessions, data.activityTypes, today)}
              inMonth={d.slice(0, 7) === month.slice(0, 7)}
              filledIn={!unfilledBlock(week[0], data.original, today)}
            />
          ))}
        </View>
      ))}
    </GlassCard>
  );
}

/** `filledIn` is false in a month with no plan yet, where an empty day isn't a rest day. */
function CalendarCell({ day, inMonth, filledIn }: { day: PlanDay; inMonth: boolean; filledIn: boolean }) {
  const done = day.status === 'done';
  const isToday = day.date === toIsoDate(new Date());
  const rest = day.status === 'rest';
  const code = rest && !day.session && !filledIn ? '' : day.code;
  const cell = (
    <View
      style={{
        height: 54,
        borderRadius: radius.sm,
        paddingVertical: 6,
        alignItems: 'center',
        justifyContent: 'space-between',
        opacity: inMonth ? 1 : 0.35,
        ...(done
          ? { backgroundColor: color.fillSolid }
          : isToday
            ? { borderWidth: 2, borderColor: color.ink }
            : rest
              ? { borderWidth: 1, borderColor: 'transparent' }
              : { borderWidth: 1, borderColor: color.fillLow }),
      }}
    >
      <AppText variant="caption" tone={done ? 'onSolid' : rest ? 'quiet' : 'ink'} tabular>
        {day.dayOfMonth}
      </AppText>
      <AppText variant="labelSm" tone={done ? 'onSolid' : rest ? 'quiet' : 'muted'} style={{ letterSpacing: 0 }}>
        {day.more ? `${code}+${day.more}` : code}
      </AppText>
    </View>
  );
  const label = `${day.weekday} ${day.dayOfMonth}, ${code || 'not planned yet'}${day.more ? ` and ${day.more} more` : ''}${day.status !== 'rest' ? `, ${statusLabel(day.status)}` : ''}`;
  if (!day.session || rest) {
    return (
      <View style={{ flex: 1 }} accessible accessibilityLabel={label}>
        {cell}
      </View>
    );
  }
  return (
    <Link href={{ pathname: '/session/[id]', params: { id: day.session.id } }} asChild>
      <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={label}>
        {cell}
      </Pressable>
    </Link>
  );
}

function GoalsCard({ month, data }: { month: IsoDate; data: PlanSnapshot }) {
  const goals = goalsFor(month, data.goals);
  const met = goals.filter((g) => goalMet(g.kind, g.target, g.currentBest)).length;
  return (
    <GlassCard padding={18} contentStyle={{ gap: 13 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <MonoLabel small>{monthName(month)} goals</MonoLabel>
        {goals.length > 0 && (
          <MonoLabel small>
            {met} of {goals.length} met
          </MonoLabel>
        )}
      </View>
      {goals.length === 0 && <AppText tone="muted">No goals set</AppText>}
      {goals.map((g) => (
        <ProgressBar
          key={`${g.month}-${g.description}`}
          label={g.description[0].toUpperCase() + g.description.slice(1)}
          value={g.currentBest === null ? 'None yet' : formatGoalValue(g.kind, g.sport, g.currentBest)}
          progress={goalMet(g.kind, g.target, g.currentBest) ? 1 : goalProgress(g.kind, g.target, g.currentBest)}
        />
      ))}
    </GlassCard>
  );
}
