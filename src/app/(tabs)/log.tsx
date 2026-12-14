import { Link } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { AppText, MonoLabel } from '../../components/AppText';
import { DataNote, LoadState } from '../../components/DataNote';
import { EffortPicker } from '../../components/EffortPicker';
import { GlassCard } from '../../components/GlassCard';
import { Screen } from '../../components/Screen';
import { Separated } from '../../components/Separator';
import { TextField } from '../../components/TextField';
import { saveLog } from '../../data/progress';
import type { ActivityType, LogEntry, Session, Workout } from '../../data/types';
import { useLogs, usePlan } from '../../data/usePlan';
import { addDays, formatDayShort, toIsoDate } from '../../lib/dates';
import { countedAs, logItems, workoutTitle, type LogItem } from '../../lib/log';
import { formatDistance } from '../../lib/workouts';
import { color, radius, space } from '../../theme';

/** The Log covers the last two weeks. */
const DAYS = 14;

// Log (canvas: "Log"): rate the latest workout, then recent activity, then Add manually.
export default function LogScreen() {
  const today = toIsoDate(new Date());
  const state = usePlan(addDays(today, -(DAYS - 1)), today);
  const data = state.data;
  const workouts = data ? [...data.workouts].sort((a, b) => b.startAt.localeCompare(a.startAt)) : [];
  const skipped = data ? data.sessions.filter((s) => s.status === 'skipped') : [];
  const logs = useLogs(
    workouts.map((w) => w.id),
    skipped.map((s) => s.id),
  );
  const latest = workouts[0];

  return (
    <Screen title="Log" eyebrow={<MonoLabel>Synced from Apple Health</MonoLabel>}>
      {!data ? (
        <LoadState state={state} />
      ) : (
        <>
          <DataNote state={state} />
          {latest && (
            <RateCard
              key={latest.id}
              workout={latest}
              session={data.sessions.find((s) => s.id === latest.matchedSessionId)}
              activityTypes={data.activityTypes}
              log={logs.find((l) => l.workoutId === latest.id)}
            />
          )}
          <Recent items={logItems(workouts.slice(1), data.sessions, data.activityTypes, logs)} empty={!latest} />
          <AddManually />
        </>
      )}
    </Screen>
  );
}

/** The newest workout with its effort and note, saved as they change. */
function RateCard({
  workout,
  session,
  activityTypes,
  log,
}: {
  workout: Workout;
  session: Session | undefined;
  activityTypes: Record<string, ActivityType>;
  log: LogEntry | undefined;
}) {
  // What's saved, until it's changed here; the log can arrive after the card first draws.
  const [edits, setEdits] = useState<{ effort?: number | null; note?: string }>({});
  const effort = edits.effort !== undefined ? edits.effort : (log?.effort ?? null);
  const note = edits.note ?? log?.note ?? '';
  // Saves quietly; only a failure is shown.
  const [failed, setFailed] = useState(false);

  const save = (next: { effort: number | null; note: string }) => {
    setFailed(false);
    saveLog({ workoutId: workout.id, sessionId: null, ...next }).catch(() => setFailed(true));
  };

  const facts = [
    formatDayShort(workout.date),
    `${Math.round(workout.durationMin)} min`,
    ...(workout.distanceM ? [formatDistance(workout.distanceM, workout.sport)] : []),
    ...(workout.avgHr ? [`Avg ${workout.avgHr} bpm`] : []),
  ];
  const activity = session ? activityTypes[session.activityTypeId] : undefined;
  return (
    <GlassCard contentStyle={{ gap: 14 }}>
      <View>
        <MonoLabel>{log ? 'Latest' : 'Just synced'}</MonoLabel>
        <AppText variant="heading" style={{ marginTop: 6 }}>
          {workoutTitle(workout, session)}
        </AppText>
        <View style={{ marginTop: 4 }}>
          <Separated items={facts} />
        </View>
      </View>
      <EffortPicker
        value={effort}
        onChange={(v) => {
          setEdits({ ...edits, effort: v });
          save({ effort: v, note });
        }}
      />
      <View style={{ gap: space[2] }}>
        <AppText>Note</AppText>
        <TextField
          value={note}
          onChangeText={(t) => setEdits({ ...edits, note: t })}
          onBlur={() => note !== (log?.note ?? '') && save({ effort, note })}
          placeholder="Legs heavy from Barry's"
          accessibilityLabel="Note"
          multiline
        />
        {failed && (
          <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
            Couldn’t save. Try again.
          </AppText>
        )}
      </View>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: space[3],
          borderTopWidth: 1,
          borderTopColor: color.hairline,
          paddingTop: space[3],
        }}
      >
        <AppText variant="small" tone="muted">
          Counted as
        </AppText>
        {session ? (
          <Link href={{ pathname: '/session/[id]', params: { id: session.id } }} asChild>
            <OutlinePill label={countedAs(session, activity)} />
          </Link>
        ) : (
          <Link href={{ pathname: '/workout/[id]', params: { id: workout.id } }} asChild>
            <OutlinePill label="Extra, assign it" />
          </Link>
        )}
      </View>
    </GlassCard>
  );
}

function OutlinePill({ label, ...rest }: { label: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      style={({ pressed }) => ({
        flexShrink: 1,
        minHeight: 36,
        justifyContent: 'center',
        paddingHorizontal: space[3],
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: color.fillLow,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <AppText variant="small" numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** Recent activity: each row opens its rating, or the skip note. */
function Recent({ items, empty }: { items: LogItem[]; empty: boolean }) {
  if (!items.length) {
    return (
      <GlassCard contentStyle={{ gap: space[2] }}>
        <AppText tone="muted">{empty ? 'No workouts in the last two weeks.' : 'Nothing else in the last two weeks.'}</AppText>
        {empty && (
          <AppText variant="small" tone="muted">
            Workouts arrive from Apple Health. Add one by hand below.
          </AppText>
        )}
      </GlassCard>
    );
  }
  return (
    <GlassCard padding={0} contentStyle={{ paddingHorizontal: 20, paddingVertical: 6 }}>
      {items.map((it, i) => (
        <Link
          key={it.key}
          href={{
            pathname: '/rate',
            params: it.kind === 'workout' ? { workout: it.id } : { session: it.id },
          }}
          asChild
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${formatDayShort(it.date)}, ${it.title}, ${it.detail}, ${it.tag}`}
            style={{
              paddingVertical: 14,
              borderTopWidth: i ? 1 : 0,
              borderTopColor: color.hairline,
            }}
          >
            {/* The row's layout sits inside: a Link passes its own style to the pressable. */}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: space[3],
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <MonoLabel small>{formatDayShort(it.date)}</MonoLabel>
                <AppText style={{ marginTop: 3 }}>{it.title}</AppText>
                <AppText variant="caption" tone="quiet" style={{ marginTop: 2 }}>
                  {it.detail}
                </AppText>
              </View>
              <Tag text={it.tag} solid={it.tag === 'On plan'} />
            </View>
          </Pressable>
        </Link>
      ))}
    </GlassCard>
  );
}

function Tag({ text, solid }: { text: string; solid: boolean }) {
  return (
    <View
      style={{
        flexShrink: 0,
        paddingVertical: 3,
        paddingHorizontal: 9,
        borderRadius: radius.pill,
        ...(solid ? { backgroundColor: color.fillSolid } : { borderWidth: 1, borderColor: color.fillLow }),
      }}
    >
      <AppText variant="caption" tone={solid ? 'onSolid' : 'ink'}>
        {text}
      </AppText>
    </View>
  );
}

/** Canvas: a glass pill, "+ Add manually". */
function AddManually() {
  return (
    <Link href="/add-workout" asChild>
      <Pressable accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
        <GlassCard cornerRadius={radius.pill} padding={0}>
          <View
            style={{
              minHeight: 52,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: space[2],
            }}
          >
            <Svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke={color.ink} strokeWidth={1.5} aria-hidden>
              <Path d="M7 1v12M1 7h12" />
            </Svg>
            <AppText>Add manually</AppText>
          </View>
        </GlassCard>
      </Pressable>
    </Link>
  );
}
