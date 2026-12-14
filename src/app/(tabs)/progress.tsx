import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Polygon, Polyline } from 'react-native-svg';
import { AppText, MonoLabel } from '../../components/AppText';
import { DataNote, LoadState } from '../../components/DataNote';
import { GlassCard } from '../../components/GlassCard';
import { Pill } from '../../components/Pill';
import { ProgressBar } from '../../components/ProgressBar';
import { Screen } from '../../components/Screen';
import { Segmented } from '../../components/Segmented';
import type { PlanSnapshot } from '../../data/source';
import type { IsoDate, MonthlyGoal, Prediction, Session } from '../../data/types';
import { usePlan, usePredictions } from '../../data/usePlan';
import { addDays, addMonths, formatDayMonth, formatDayShort, monthName, toIsoDate } from '../../lib/dates';
import { formatGoalValue, formatRaceTime, formatWeeklyChange, goalMet, goalProgress } from '../../lib/format';
import { TEST_NAME } from '../../lib/change';
import { formatClock, formatLegTime, legOf, mostToGain, testResults, type Leg } from '../../lib/predictor';
import {
  classesDone,
  donePercent,
  formatTimeChange,
  hoursByPeriod,
  monthOf,
  nextTest,
  periods,
  predictionChange,
  testSummaries,
  trendPoints,
  type PeriodHours,
  type ProgressView,
  type TestSummary,
} from '../../lib/progress';
import { goalsFor } from '../../lib/plan';
import { goalMonth } from '../../lib/season';
import { color, radius, space } from '../../theme';

// Progress (canvas: "Progress"): the predictor's trend and split, hours per week, this month's
// goals and the tests. Week shows the last eight weeks, Month the last six months.
export default function ProgressScreen() {
  const today = toIsoDate(new Date());
  const [view, setView] = useState<ProgressView>('week');
  // Six months back for the month view and past tests; eight weeks ahead for the next test.
  const state = usePlan(addMonths(`${today.slice(0, 7)}-01`, -5), addDays(today, 56));
  const predictions = usePredictions();
  const data = state.data;
  const first = predictions.at(-1);

  return (
    <Screen
      title="Progress"
      eyebrow={first ? <MonoLabel>Since {formatDayMonth(first.timestamp.slice(0, 10))}</MonoLabel> : undefined}
      titleAccessory={
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
        />
      }
    >
      {!data ? (
        <LoadState state={state} />
      ) : (
        <>
          <DataNote state={state} />
          <PredictorCard predictions={predictions} view={view} />
          <HoursCard data={data} view={view} today={today} />
          <GoalsCard goals={goalsFor(today, data.goals)} today={today} />
          <TestsCard data={data} today={today} />
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- predictor

const LEG_NAME: Record<Leg, string> = {
  swim: 'Swim',
  bike: 'Bike',
  run: 'Run',
};

function PredictorCard({ predictions, view }: { predictions: Prediction[]; view: ProgressView }) {
  const p = predictions[0];
  if (!p) {
    return (
      <GlassCard contentStyle={{ gap: space[3] }}>
        <MonoLabel>Predicted finish</MonoLabel>
        <AppText>No prediction yet</AppText>
        <AppText variant="small" tone="muted">
          It needs a recent swim, ride and run, or an estimate for each. Add estimates, or plan a test from the Plan.
        </AppText>
        <Link href="/predictor" asChild>
          <Pill label="Add estimates" variant="ghost" />
        </Link>
      </GlassCard>
    );
  }
  const change = predictionChange(predictions, view);
  const gain = mostToGain(p);
  return (
    <Link href="/predictor" asChild>
      <Pressable accessibilityRole="button" accessibilityHint="Opens what the prediction is based on">
        <GlassCard contentStyle={{ gap: space[4] }}>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
            }}
          >
            <View>
              <MonoLabel>Predicted finish</MonoLabel>
              <AppText variant="display" tabular style={{ marginTop: 6 }}>
                {formatRaceTime(p.totalMin)}
              </AppText>
              <AppText variant="small" tone="muted" style={{ marginTop: 6 }}>
                likely {formatRaceTime(p.rangeMin[0])} to {formatRaceTime(p.rangeMin[1])}
              </AppText>
            </View>
            {change !== null && <Badge text={formatWeeklyChange(change)} />}
          </View>
          <Trend predictions={predictions} />
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: color.hairline,
              paddingTop: 14,
            }}
          >
            <Split p={p} gain={gain} />
            <AppText variant="small" tone="muted" style={{ marginTop: space[3] }}>
              Most to gain: <AppText variant="small">{LEG_NAME[gain].toLowerCase()}</AppText>
            </AppText>
          </View>
        </GlassCard>
      </Pressable>
    </Link>
  );
}

function Badge({ text }: { text: string }) {
  return (
    <View
      style={{
        paddingVertical: 5,
        paddingHorizontal: 10,
        borderRadius: radius.pill,
        backgroundColor: color.glassFill,
      }}
    >
      <MonoLabel tone="ink">{text}</MonoLabel>
    </View>
  );
}

/** The prediction over time, with its likely range as a band (canvas: "C Trend"). */
function Trend({ predictions }: { predictions: Prediction[] }) {
  // Drawn at its real width, so the dot stays round.
  const [w, setWidth] = useState(0);
  const points = trendPoints(predictions);
  if (points.length < 2) return null;
  const h = 96;
  const pad = 10;
  const lo = Math.min(...points.map((p) => p.low));
  const hi = Math.max(...points.map((p) => p.high));
  const x = (v: number) => pad + v * (w - 2 * pad);
  // Faster is higher up.
  const y = (min: number) => pad + ((min - lo) / Math.max(1, hi - lo)) * (h - 2 * pad);
  const line = points.map((p) => `${x(p.x)},${y(p.total)}`).join(' ');
  const band = [
    ...points.map((p) => `${x(p.x)},${y(p.low)}`),
    ...[...points].reverse().map((p) => `${x(p.x)},${y(p.high)}`),
  ].join(' ');
  const last = points[points.length - 1];
  const oldest = predictions[predictions.length - 1];
  return (
    <View>
      <View
        accessible
        accessibilityRole="image"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessibilityLabel={`Predicted finish since ${formatDayMonth(oldest.timestamp.slice(0, 10))}, from ${formatRaceTime(points[0].total)} to ${formatRaceTime(last.total)}, with the likely range as a band`}
      >
        <Svg width={w} height={h}>
          <Polygon points={band} fill={color.glassFill} />
          <Polyline points={line} fill="none" stroke={color.ink} strokeWidth={1.5} strokeLinejoin="round" />
          <Circle cx={x(last.x)} cy={y(last.total)} r={4.5} fill={color.ink} />
        </Svg>
      </View>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          marginTop: 6,
        }}
        aria-hidden
      >
        <MonoLabel small>
          {formatDayMonth(oldest.timestamp.slice(0, 10))} {formatRaceTime(points[0].total)}
        </MonoLabel>
        <MonoLabel small tone="ink">
          Now
        </MonoLabel>
      </View>
    </View>
  );
}

/** Swim, T1, bike, T2, run as one bar; the leg with most to gain solid (canvas: "B Split by leg"). */
function Split({ p, gain }: { p: Prediction; gain: Leg }) {
  const parts = [
    { key: 'swim', min: p.legs.swimMin, leg: 'swim' as Leg },
    { key: 't1', min: p.legs.t1Min },
    { key: 'bike', min: p.legs.bikeMin, leg: 'bike' as Leg },
    { key: 't2', min: p.legs.t2Min },
    { key: 'run', min: p.legs.runMin, leg: 'run' as Leg },
  ];
  const label = `Split: swim ${formatLegTime(p.legs.swimMin)}, bike ${formatLegTime(p.legs.bikeMin)}, run ${formatLegTime(p.legs.runMin)}, transitions ${Math.round(p.legs.t1Min + p.legs.t2Min)} min`;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <View style={{ flexDirection: 'row', gap: 3, height: 28 }}>
        {parts.map((part) => (
          <View
            key={part.key}
            style={{
              flexGrow: Math.max(part.min, 0.1),
              flexBasis: 0,
              borderRadius: part.leg ? 7 : 4,
              backgroundColor: !part.leg ? color.track : part.leg === gain ? color.ink : color.fillMid,
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 3, marginTop: space[2] }}>
        {parts.map((part) => (
          <View
            key={part.key}
            style={{
              flexGrow: Math.max(part.min, 0.1),
              flexBasis: 0,
              minWidth: part.leg ? 34 : 0,
            }}
          >
            {part.leg && (
              <>
                <AppText variant="caption" tone="muted">
                  {LEG_NAME[part.leg]}
                </AppText>
                <AppText variant="small" tabular>
                  {formatLegTime(part.min)}
                </AppText>
              </>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- hours

function HoursCard({ data, view, today }: { data: PlanSnapshot; view: ProgressView; today: IsoDate }) {
  const list = periods(view, today);
  const hours = hoursByPeriod(list, data.sessions, data.workouts, data.activityTypes);
  // Done against what was due up to today, not the rest of this week's or month's plan.
  const pct = donePercent(hoursByPeriod(list, data.sessions, data.workouts, data.activityTypes, today));
  const classes = classesDone(data.sessions, data.activityTypes, list[0].from, today);
  const span = view === 'week' ? '8 weeks' : '6 months';
  return (
    <GlassCard contentStyle={{ gap: 14 }}>
      <MonoLabel>Hours per {view}</MonoLabel>
      <Bars hours={hours} span={span} />
      <View
        style={{
          flexDirection: 'row',
          borderTopWidth: 1,
          borderTopColor: color.hairline,
          paddingTop: space[3],
        }}
      >
        <View style={{ flex: 1 }}>
          <AppText variant="caption" tone="muted">
            Done vs planned
          </AppText>
          <AppText tabular>{pct === null ? 'None planned' : `${pct}%`}</AppText>
        </View>
        <View
          style={{
            flex: 1,
            borderLeftWidth: 1,
            borderLeftColor: color.rule,
            paddingLeft: space[3],
          }}
        >
          <AppText variant="caption" tone="muted">
            Classes
          </AppText>
          <AppText tabular>
            {classes} in {span}
          </AppText>
        </View>
      </View>
    </GlassCard>
  );
}

/** Planned as an outline, done filled inside it; the current period lighter, since it isn't over. */
function Bars({ hours, span }: { hours: PeriodHours[]; span: string }) {
  const max = Math.max(1, ...hours.map((h) => Math.max(h.planned, h.done))) * 1.07;
  const label = `Hours done against planned over the last ${span}: ${hours
    .map((h) => `${h.label === 'Now' ? 'now' : h.label}, ${h.done.toFixed(1)} of ${h.planned.toFixed(1)}`)
    .join('; ')}`;
  return (
    <View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: space[2],
          height: 110,
        }}
      >
        {hours.map((h, i) => (
          <View key={h.label + i} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
            {h.planned > 0 && (
              <View
                style={{
                  height: `${(h.planned / max) * 100}%`,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: color.fillLow,
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                }}
              />
            )}
            {h.done > 0 && (
              <View
                style={{
                  position: 'absolute',
                  left: 3,
                  right: 3,
                  bottom: 3,
                  height: `${Math.max(0, (h.done / max) * 100 - 3)}%`,
                  minHeight: 3,
                  borderRadius: 4,
                  backgroundColor: i === hours.length - 1 ? color.fillMid : color.fillSolid,
                }}
              />
            )}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: space[2], marginTop: space[2] }} aria-hidden>
        {hours.map((h, i) => (
          <MonoLabel key={h.label + i} small tone={h.label === 'Now' ? 'ink' : 'muted'} style={{ flex: 1, textAlign: 'center' }}>
            {h.label}
          </MonoLabel>
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- goals

function GoalsCard({ goals, today }: { goals: MonthlyGoal[]; today: IsoDate }) {
  const met = goals.filter((g) => goalMet(g.kind, g.target, g.currentBest)).length;
  return (
    <GlassCard contentStyle={{ gap: 13 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <MonoLabel>{monthName(goalMonth(today))} goals</MonoLabel>
        {goals.length > 0 && (
          <MonoLabel>
            {met} of {goals.length} met
          </MonoLabel>
        )}
      </View>
      {goals.length === 0 && <AppText tone="muted">No goals set for {monthName(goalMonth(today))}</AppText>}
      {goals.map((g) => (
        <ProgressBar
          key={g.id}
          label={sentence(g.description)}
          value={g.currentBest === null ? 'Not started' : formatGoalValue(g.kind, g.sport, g.currentBest)}
          progress={goalProgress(g.kind, g.target, g.currentBest)}
        />
      ))}
    </GlassCard>
  );
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------- tests

function TestsCard({ data, today }: { data: PlanSnapshot; today: IsoDate }) {
  const results = testResults(data.sessions, data.workouts, legOf(data.activityTypes)).filter((r) => r.date <= today);
  const summaries = testSummaries(results);
  const next = nextTest(data.sessions, today);
  return (
    <GlassCard contentStyle={{ gap: 0 }} padding={20}>
      <MonoLabel style={{ marginBottom: 4 }}>Tests</MonoLabel>
      {summaries.length === 0 && (
        <AppText tone="muted" style={{ paddingVertical: space[3] }}>
          No tests yet. A swim 400 m, bike 20 km or run 5 km test sets the predictor’s pace for that leg.
        </AppText>
      )}
      {summaries.map((s, i) => (
        <TestRow key={s.leg} summary={s} first={i === 0} />
      ))}
      <NextTestRow session={next} data={data} first={summaries.length === 0} />
    </GlassCard>
  );
}

function TestRow({ summary: s, first }: { summary: TestSummary; first: boolean }) {
  return (
    <View style={[rowStyle, first && { borderTopWidth: 0 }]}>
      <View style={{ flex: 1 }}>
        <AppText>{TEST_NAME[s.leg]}</AppText>
        <AppText variant="caption" tone="quiet" style={{ marginTop: 2 }}>
          {s.previous
            ? `Was ${formatClock(s.previous.timeMin * 60)} in ${monthOf(s.previous.date)}`
            : formatDayShort(s.latest.date)}
        </AppText>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <AppText variant="heading" tabular>
          {formatClock(s.latest.timeMin * 60)}
        </AppText>
        {s.changeS !== null && (
          <MonoLabel small tone="muted">
            {formatTimeChange(s.changeS)}
          </MonoLabel>
        )}
      </View>
    </View>
  );
}

function NextTestRow({ session, data, first }: { session: Session | undefined; data: PlanSnapshot; first: boolean }) {
  const leg = session ? legOf(data.activityTypes)(session) : null;
  return (
    <View style={[rowStyle, first && { borderTopWidth: 0 }]}>
      <AppText variant="small" tone="muted">
        Next test
      </AppText>
      <AppText variant="small">{session && leg ? `${TEST_NAME[leg]}, ${formatDayShort(session.date)}` : 'None planned'}</AppText>
    </View>
  );
}

const rowStyle = {
  flexDirection: 'row' as const,
  justifyContent: 'space-between' as const,
  alignItems: 'center' as const,
  gap: space[3],
  paddingVertical: space[3],
  borderTopWidth: 1,
  borderTopColor: color.hairline,
};
