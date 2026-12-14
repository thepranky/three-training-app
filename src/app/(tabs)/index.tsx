import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { AppText, MonoLabel } from '../../components/AppText';
import { GlassCard } from '../../components/GlassCard';
import { Screen } from '../../components/Screen';
import { WhoopAction, WhoopNote, useWhoop } from '../../components/WhoopConnect';
import { Separated } from '../../components/Separator';
import { StatRow } from '../../components/StatRow';
import { WeekStrip } from '../../components/WeekStrip';
import { WorkoutShape } from '../../components/WorkoutShape';
import { DataNote, LoadState } from '../../components/DataNote';
import type { ActivityType, Prediction, Recovery, Session } from '../../data/types';
import { useTodaysPhoto } from '../../data/photo';
import { usePlan } from '../../data/usePlan';
import { linePoints } from '../../lib/chart';
import { addDays, daysBetween, formatDayShort, mondayOf, monthName, toIsoDate, weekdayLetter } from '../../lib/dates';
import { formatDuration, formatRaceTime, formatSleep, formatWeeklyChange, goalProgress } from '../../lib/format';
import { photoSubject } from '../../lib/photo';
import { daysToRace, goalFor, phaseOn, sessionMinutes, trainingOn, weeklyPredictionChange } from '../../lib/plan';
import { goalDates, goalMonth } from '../../lib/season';
import { buildWeek, weekCount } from '../../lib/week';
import { color, radius, space, type } from '../../theme';

const SESSION_TYPE_NAMES: Record<Session['sessionType'], string> = {
  easy: 'Easy',
  endurance: 'Endurance',
  tempo: 'Tempo',
  intervals: 'Intervals',
  long: 'Long',
  test: 'Test',
  technique: 'Technique',
  brick: 'Brick',
  strength: 'Strength',
  class: 'Class',
  rest: 'Rest',
};

/** Today's range: the last 7 days of recovery, this week, and next week so the offline copy lasts. */
function todayRange(today: string) {
  const monday = mondayOf(today);
  const from = addDays(today, -6) < monday ? addDays(today, -6) : monday;
  return { from, to: addDays(monday, 13) };
}

/** Small text straight on the photo, readable when the photo behind it is bright. */
const overPhoto = { textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } };

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export default function TodayScreen() {
  const today = toIsoDate(new Date());
  const { from, to } = todayRange(today);
  const state = usePlan(from, to, 'today');
  const data = state.data;
  const subject = data && photoSubject(today, data.sessions, data.activityTypes);
  useTodaysPhoto(subject);

  if (!data) {
    return (
      <Screen photo="sport" photoSubject={subject}>
        <LoadState state={state} />
      </Screen>
    );
  }

  const race = data.race;
  const phase = phaseOn(today, data.phases);
  const days = race ? daysToRace(race, today) : null;
  const sessions = trainingOn(today, data.sessions);
  const week = buildWeek(today, data.sessions, data.activityTypes);
  const count = weekCount(week);
  const goal = goalFor(today, data.goals);
  const recovery = data.recovery.filter((r) => r.date <= today && r.date > addDays(today, -7));

  return (
    <Screen photo="sport" photoSubject={subject}>
      <DataNote state={state} />
      {/* Date, phase and race countdown over the photo */}
      <View style={{ marginBottom: 120, gap: 2 }}>
        <Separated
          items={[formatDayShort(today), ...(phase ? [phase.name] : [])]}
          variant="label"
          tone="muted"
          style={{ fontSize: 11 }}
        />
        {race && days !== null && (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 6 }}>
            <AppText variant="displayXl" tabular accessibilityLabel={`${days} days to ${race.name}`}>
              {days}
            </AppText>
            <AppText variant="body" style={overPhoto} aria-hidden>
              {'days to\n'}
              {race.name}
            </AppText>
          </View>
        )}
      </View>

      {sessions.length === 0 && <SessionCard />}
      {sessions.map((s) => (
        <SessionCard key={s.id} session={s} activity={data.activityTypes[s.activityTypeId]} />
      ))}

      <GlassCard padding={18} contentStyle={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <MonoLabel>This week</MonoLabel>
          <AppText style={{ fontSize: 17 }} accessibilityLabel={`${count.done} of ${count.planned} sessions done`}>
            {count.done}/{count.planned}
          </AppText>
        </View>
        <WeekStrip days={week} />
      </GlassCard>

      <RecoveryCard recovery={recovery} />

      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <GlassCard size="md" padding={space[4]} style={{ flex: 1 }} contentStyle={halfCard}>
          <MonoLabel>{monthName(goalMonth(today))} goal</MonoLabel>
          {goal ? (
            <View>
              <AppText variant="display" tabular>
                {Math.floor(goalProgress(goal.kind, goal.target, goal.currentBest) * 100)}
                <AppText style={{ fontSize: 20, letterSpacing: 0 }}>%</AppText>
              </AppText>
              <AppText style={{ fontSize: 12.5, lineHeight: 17, marginTop: space[2] }}>{sentence(goal.description)}</AppText>
            </View>
          ) : (
            <AppText tone="muted">No goal set</AppText>
          )}
          <AppText variant="caption" tone="muted">
            {daysBetween(today, goalDates(goalMonth(today)).to)} days left
          </AppText>
        </GlassCard>

        <PredictedCard predictions={data.predictions} />
      </View>
    </Screen>
  );
}

function PredictedCard({ predictions }: { predictions: Prediction[] }) {
  const p = predictions[0];
  const change = weeklyPredictionChange(predictions);
  return (
    <GlassCard size="md" padding={space[4]} style={{ flex: 1 }} contentStyle={halfCard}>
      <MonoLabel>Predicted</MonoLabel>
      {p ? (
        <View>
          <AppText variant="display" tabular>
            {formatRaceTime(p.totalMin)}
          </AppText>
          <AppText style={{ fontSize: 12.5, marginTop: space[2] }}>
            likely {formatRaceTime(p.rangeMin[0])} to {formatRaceTime(p.rangeMin[1])}
          </AppText>
        </View>
      ) : (
        <AppText tone="muted">No prediction yet</AppText>
      )}
      {change !== null ? (
        <View style={{ alignSelf: 'flex-start', paddingVertical: 4, paddingHorizontal: 9, borderRadius: radius.pill, backgroundColor: color.glassFill }}>
          <MonoLabel tone="ink" style={{ fontSize: 10 }}>
            {formatWeeklyChange(change)}
          </MonoLabel>
        </View>
      ) : (
        <View />
      )}
    </GlassCard>
  );
}

const halfCard = { gap: space[3], minHeight: 170 - 2 * space[4], justifyContent: 'space-between' } as const;

function SessionCard({ session, activity }: { session?: Session; activity?: ActivityType }) {
  if (!session || session.sessionType === 'rest') {
    return (
      <GlassCard contentStyle={{ gap: 18 }}>
        <MonoLabel>Today</MonoLabel>
        <AppText variant="display">Rest</AppText>
      </GlassCard>
    );
  }
  const minutes = sessionMinutes(session, activity);
  const sportName = activity?.name ?? session.title;
  return (
    <Link href={{ pathname: '/session/[id]', params: { id: session.id } }} asChild>
      <Pressable accessibilityRole="button" accessibilityHint="Opens the session">
    <GlassCard contentStyle={{ gap: 18 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <MonoLabel>Today</MonoLabel>
        <Separated
          items={[...(minutes > 0 ? [formatDuration(minutes)] : []), SESSION_TYPE_NAMES[session.sessionType]]}
          tone="muted"
        />
      </View>
      <AppText variant="display">{sportName}</AppText>
      {session.steps && <WorkoutShape steps={session.steps} />}
    </GlassCard>
      </Pressable>
    </Link>
  );
}

/** No recovery this week: connect WHOOP, or wait for its first scored night. */
function NoRecovery() {
  const whoop = useWhoop();
  const connected = !!whoop.status?.connected;
  return (
    <GlassCard padding={18} contentStyle={{ gap: space[3] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[3] }}>
        <View style={{ flex: 1, gap: space[2] }}>
          <MonoLabel>Recovery</MonoLabel>
          <AppText tone="muted">{connected ? 'No recovery from WHOOP this week yet' : 'Recovery comes from WHOOP'}</AppText>
        </View>
        {whoop.status?.available && !connected && <WhoopAction whoop={whoop} />}
      </View>
      <WhoopNote whoop={whoop} />
    </GlassCard>
  );
}

const CHART_HEIGHT = 64;

function RecoveryCard({ recovery: all }: { recovery: Recovery[] }) {
  // Drawn at its real width: stretching a drawing to fit turns the dot into an oval.
  const [width, setWidth] = useState(0);
  const recovery = all.filter((r): r is Recovery & { recoveryPct: number } => r.recoveryPct !== null);
  const latest = recovery[recovery.length - 1];
  if (!latest) return <NoRecovery />;
  const points = linePoints(recovery.map((r) => r.recoveryPct), { width, height: CHART_HEIGHT, pad: 6 });
  const last = points[points.length - 1];
  return (
    <GlassCard padding={18} contentStyle={{ gap: space[3] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <MonoLabel>Recovery</MonoLabel>
        <AppText style={{ ...type.display, fontSize: 34, lineHeight: 40, letterSpacing: -0.04 * 34 }}>{latest.recoveryPct}%</AppText>
      </View>
      <View>
        <View
          accessible
          accessibilityRole="image"
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessibilityLabel={`Recovery over the last 7 days: ${recovery.map((r) => r.recoveryPct).join(', ')}. ${latest.recoveryPct} today`}
        >
          <Svg width={width} height={CHART_HEIGHT}>
            <Polyline
              points={points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
              fill="none"
              stroke={color.inkMuted}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
            <Circle cx={last.x} cy={last.y} r={4.5} fill={color.ink} />
          </Svg>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4, paddingHorizontal: 2 }} aria-hidden>
          {recovery.map((r, i) => (
            <MonoLabel key={r.date} small tone={i === recovery.length - 1 ? 'ink' : 'quiet'}>
              {weekdayLetter(r.date)}
            </MonoLabel>
          ))}
        </View>
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: color.hairline, paddingTop: space[3] }}>
        <StatRow
          stats={[
            { label: 'HRV', value: latest.hrvMs === null ? 'None' : `${latest.hrvMs} ms` },
            { label: 'Resting HR', value: latest.restingHr === null ? 'None' : `${latest.restingHr} bpm` },
            { label: 'Sleep', value: latest.sleepMin === null ? 'None' : formatSleep(latest.sleepMin) },
          ]}
        />
      </View>
    </GlassCard>
  );
}
