import { Link, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppText, MonoLabel } from '../../components/AppText';
import { GlassCard } from '../../components/GlassCard';
import { IconButton } from '../../components/IconButton';
import { Pill } from '../../components/Pill';
import { Screen } from '../../components/Screen';
import { Separated } from '../../components/Separator';
import type { WorkoutWithOptions } from '../../data/source';
import { assignWorkout } from '../../data/sync';
import { useWorkout } from '../../data/usePlan';
import { formatDayShort } from '../../lib/dates';
import { assignableSessions, formatStartTime, healthTypeLabel, workoutFacts } from '../../lib/workouts';
import { color, space } from '../../theme';

// A workout from Apple Health. Not drawn on the canvas; built from the design system's parts.
// Brief: "anything unmatched shows as an extra session I can assign or keep."
export default function WorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useWorkout(id);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const w = state.data?.workout;

  return (
    <Screen photo="quiet" tabBar={false}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <IconButton icon="back" label="Back" onPress={back} />
        {w && (
          <Separated
            items={[formatDayShort(w.date), formatStartTime(w.startAt), w.matchedSessionId ? 'Done' : 'Extra']}
            variant="label"
            tone="muted"
          />
        )}
      </View>
      {state.status === 'loading' && <AppText tone="muted">Loading</AppText>}
      {state.status === 'missing' && <AppText tone="muted">This workout no longer exists.</AppText>}
      {state.status === 'error' && (
        <GlassCard contentStyle={{ gap: space[2] }}>
          <AppText>Couldn’t load the workout.</AppText>
          {state.error && <AppText tone="muted">{state.error}</AppText>}
        </GlassCard>
      )}
      {state.data && <Detail data={state.data} />}
    </Screen>
  );
}

function Detail({ data }: { data: WorkoutWithOptions }) {
  const { workout, matched } = data;
  return (
    <>
      <View style={{ marginTop: 90, marginBottom: space[2] }}>
        <MonoLabel>{workout.manual ? 'Added by hand' : 'Apple Health'}</MonoLabel>
        <AppText variant="display" accessibilityRole="header" style={{ marginTop: 6 }}>
          {healthTypeLabel(workout.healthkitType)}
        </AppText>
      </View>

      <GlassCard contentStyle={{ paddingVertical: space[2] }}>
        {workoutFacts(workout).map((f, i) => (
          <View
            key={f.label}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingVertical: space[3],
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: color.hairline,
            }}
          >
            <AppText tone="muted">{f.label}</AppText>
            <AppText tabular>{f.value}</AppText>
          </View>
        ))}
      </GlassCard>

      {matched ? (
        <Link href={{ pathname: '/session/[id]', params: { id: matched.session.id } }} asChild>
          <Pressable accessibilityRole="button">
            <GlassCard contentStyle={{ gap: space[2] }}>
              <MonoLabel>Completes</MonoLabel>
              <AppText>{matched.session.title}</AppText>
            </GlassCard>
          </Pressable>
        </Link>
      ) : (
        <AssignCard data={data} />
      )}
    </>
  );
}

function AssignCard({ data }: { data: WorkoutWithOptions }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const options = assignableSessions(data.workout, data.sessions, new Set(data.taken));

  async function assign(sessionId: string) {
    setBusy(sessionId);
    setError(null);
    try {
      await assignWorkout(data.workout.id, sessionId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <GlassCard contentStyle={{ gap: space[3] }}>
      <MonoLabel>Extra session</MonoLabel>
      {options.length === 0 ? (
        <AppText tone="muted">Nothing else was planned that day, so it’s kept as an extra.</AppText>
      ) : (
        <>
          <AppText tone="muted">Kept as an extra. If it was one of that day’s sessions, mark that session done.</AppText>
          {options.map((s) => {
            const activity = data.activityTypes[s.activityTypeId];
            return (
              <View
                key={s.id}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  {activity && <MonoLabel small>{activity.code}</MonoLabel>}
                  <AppText numberOfLines={1} style={{ marginTop: 3 }}>
                    {s.title}
                  </AppText>
                </View>
                <Pill
                  label={busy === s.id ? 'Saving' : 'Mark done'}
                  variant="ghost"
                  onPress={() => !busy && assign(s.id)}
                />
              </View>
            );
          })}
        </>
      )}
      {error && (
        <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
    </GlassCard>
  );
}
