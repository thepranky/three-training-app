import { Link } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { ActivityType, Session, SportBucket, Workout } from '../../data/types';
import { formatDuration } from '../../lib/format';
import { peakEffort, sessionMinutes, stepRows } from '../../lib/plan';
import { formatStartTime, workoutFacts } from '../../lib/workouts';
import { color, radius, space } from '../../theme';
import { AppText, MonoLabel } from '../AppText';
import { GlassCard } from '../GlassCard';
import { Pill } from '../Pill';
import { Separated } from '../Separator';
import { WorkoutShape } from '../WorkoutShape';

const BUCKET_NAME: Record<SportBucket, string> = { swim: 'Swim', bike: 'Bike', run: 'Run', strength: 'Strength' };
const SEGMENT_FILL = [color.fillSolid, color.fillMid, color.fillLow, color.track];

/** Session detail (canvas: "Session detail" and "Class detail"), inside the session sheet. */
export function DetailView({
  session,
  activity,
  workout,
  onEditCredit,
}: {
  session: Session;
  activity: ActivityType | undefined;
  workout: Workout | null;
  onEditCredit: () => void;
}) {
  const minutes = sessionMinutes(session, activity);
  const facts = [
    ...(minutes > 0 ? [formatDuration(minutes)] : []),
    ...(session.steps ? [`Up to effort ${peakEffort(session.steps)} of 10`] : []),
    ...(activity?.creditMinutes && activity.isHard ? ['Hard session'] : []),
    ...(session.isAnchor ? ['Key session'] : []),
  ];

  return (
    <>
      <View style={{ marginBottom: space[1] }}>
        {activity && <MonoLabel>{activity.creditMinutes ? 'Class' : activity.name}</MonoLabel>}
        <AppText variant="title" accessibilityRole="header" style={{ marginTop: 6 }}>
          {session.sessionType === 'rest' ? 'Rest day' : session.title}
        </AppText>
        {facts.length > 0 && (
          <View style={{ marginTop: 10 }}>
            <Separated items={facts} tone="muted" />
          </View>
        )}
      </View>

      {session.steps && (
        <GlassCard contentStyle={{ gap: space[4] }}>
          <WorkoutShape steps={session.steps} height={70} />
          <View>
            {stepRows(session.steps).map((row) => (
              <View
                key={row.label}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  gap: space[3],
                  paddingVertical: space[3],
                  borderTopWidth: 1,
                  borderTopColor: color.hairline,
                }}
              >
                <View style={{ flex: 1 }}>
                  <AppText>{row.label}</AppText>
                  <AppText variant="caption" tone="muted" style={{ marginTop: 2 }}>
                    {row.detail}
                  </AppText>
                </View>
                <AppText tabular>{formatDuration(row.minutes)}</AppText>
              </View>
            ))}
          </View>
        </GlassCard>
      )}

      {activity?.creditMinutes && <CountedAs activity={activity} onEdit={onEditCredit} />}

      {workout && <Recorded workout={workout} />}

      {session.purpose !== '' && session.sessionType !== 'rest' && (
        <GlassCard contentStyle={{ gap: space[2] }}>
          <MonoLabel>Why this session</MonoLabel>
          <AppText>{session.purpose}</AppText>
        </GlassCard>
      )}
    </>
  );
}

/** What a class counts towards (canvas: "Counted as"), with the split drawn as a bar. */
function CountedAs({ activity, onEdit }: { activity: ActivityType; onEdit: () => void }) {
  const parts = (Object.entries(activity.creditMinutes ?? {}) as [SportBucket, number][]).filter(([, m]) => m > 0);
  const label = parts.map(([b, m]) => `${m} minutes of ${BUCKET_NAME[b].toLowerCase()}`).join(', ');
  return (
    <GlassCard contentStyle={{ gap: 14 }}>
      <MonoLabel>Counted as</MonoLabel>
      <View accessible accessibilityRole="image" accessibilityLabel={`Counted as ${label}`} style={{ flexDirection: 'row', gap: 3, height: 36 }}>
        {parts.map(([b, m], i) => (
          <View key={b} style={{ flex: m, borderRadius: radius.sm, backgroundColor: SEGMENT_FILL[i % SEGMENT_FILL.length] }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {parts.map(([b, m], i) => (
          <View
            key={b}
            style={{ flex: 1, paddingLeft: i === 0 ? 0 : space[3], borderLeftWidth: i === 0 ? 0 : 1, borderLeftColor: color.rule }}
          >
            <AppText variant="caption" tone="muted">
              {BUCKET_NAME[b]}
            </AppText>
            <AppText tabular>{formatDuration(m)}</AppText>
          </View>
        ))}
      </View>
      <Pill label="Edit what this counts as" variant="ghost" onPress={onEdit} />
    </GlassCard>
  );
}

/** What Apple Health recorded for a completed session. */
function Recorded({ workout }: { workout: Workout }) {
  return (
    <Link href={{ pathname: '/workout/[id]', params: { id: workout.id } }} asChild>
      <Pressable accessibilityRole="button">
        <GlassCard contentStyle={{ gap: space[2] }}>
          <MonoLabel>Done at {formatStartTime(workout.startAt)}, from Apple Health</MonoLabel>
          <Separated items={workoutFacts(workout).slice(0, 3).map((f) => f.value)} tone="ink" />
        </GlassCard>
      </Pressable>
    </Link>
  );
}
