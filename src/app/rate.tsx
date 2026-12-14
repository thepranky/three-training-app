import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText, MonoLabel } from '../components/AppText';
import { EffortPicker } from '../components/EffortPicker';
import { Pill } from '../components/Pill';
import { Separated } from '../components/Separator';
import { Sheet } from '../components/Sheet';
import { TextField } from '../components/TextField';
import { saveLog } from '../data/progress';
import { useLogs, useSession, useWorkout } from '../data/usePlan';
import { formatDayShort } from '../lib/dates';
import { workoutTitle } from '../lib/log';
import { formatDistance } from '../lib/workouts';
import { space } from '../theme';

// Rate a workout from the Log, or say why a session was skipped (brief, Log: "RPE (1 to 10),
// notes, 'skipped because...'"). Not drawn on the canvas; built from the Log card's parts.
export default function RateSheet() {
  const params = useLocalSearchParams<{ workout?: string; session?: string }>();
  return params.workout ? <RateWorkout id={params.workout} /> : <SkipNote id={params.session ?? ''} />;
}

const close = () => (router.canGoBack() ? router.back() : router.replace('/log'));

function RateWorkout({ id }: { id: string }) {
  const item = useWorkout(id);
  const [log] = useLogs([id], []);
  // What's saved, until it's changed here.
  const [edits, setEdits] = useState<{ effort?: number | null; note?: string }>({});
  const effort = edits.effort !== undefined ? edits.effort : (log?.effort ?? null);
  const note = edits.note ?? log?.note ?? '';
  const w = item.data?.workout;
  if (!w) return <Missing status={item.status} />;
  const facts = [
    formatDayShort(w.date),
    `${Math.round(w.durationMin)} min`,
    ...(w.distanceM ? [formatDistance(w.distanceM, w.sport)] : []),
    ...(w.avgHr ? [`Avg ${w.avgHr} bpm`] : []),
  ];
  return (
    <Form
      onSave={() => saveLog({ workoutId: id, sessionId: null, effort, note })}
      header={
        <View>
          <MonoLabel small>{w.manual ? 'Added by hand' : 'From Apple Health'}</MonoLabel>
          <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
            {workoutTitle(w, item.data?.matched?.session)}
          </AppText>
          <View style={{ marginTop: 6 }}>
            <Separated items={facts} />
          </View>
        </View>
      }
    >
      <EffortPicker value={effort} onChange={(v) => setEdits({ ...edits, effort: v })} />
      <View style={{ gap: space[2] }}>
        <AppText>Note</AppText>
        <TextField value={note} onChangeText={(t) => setEdits({ ...edits, note: t })} placeholder="How it went" accessibilityLabel="Note" multiline />
      </View>
    </Form>
  );
}

function SkipNote({ id }: { id: string }) {
  const item = useSession(id);
  const [log] = useLogs([], [id]);
  const [edited, setNote] = useState<string | null>(null);
  const note = edited ?? log?.note ?? '';
  const s = item.data?.session;
  if (!s) return <Missing status={item.status} />;
  return (
    <Form
      onSave={() => saveLog({ workoutId: null, sessionId: id, effort: null, note: note.trim() })}
      header={
        <View>
          <MonoLabel small>{formatDayShort(s.date)}</MonoLabel>
          <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
            {s.title}, skipped
          </AppText>
        </View>
      }
    >
      <View style={{ gap: space[2] }}>
        <AppText>Skipped because</AppText>
        <TextField value={note} onChangeText={setNote} placeholder="Work ran late" accessibilityLabel="Skipped because" multiline />
      </View>
    </Form>
  );
}

function Form({ header, children, onSave }: { header: React.ReactNode; children: React.ReactNode; onSave: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      footer={
        <View style={{ gap: space[2] }}>
          {error && (
            <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
              {error}
            </AppText>
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pill label="Cancel" variant="ghost" onPress={close} style={{ flex: 1, minHeight: 52 }} />
            <Pill label={busy ? 'Saving' : 'Save'} onPress={() => !busy && save()} style={{ flex: 2, minHeight: 52 }} />
          </View>
        </View>
      }
    >
      {header}
      {children}
    </Sheet>
  );
}

function Missing({ status }: { status: string }) {
  return (
    <Sheet footer={<Pill label="Close" variant="ghost" block onPress={close} />}>
      <AppText tone="muted">{status === 'loading' ? 'Loading' : status === 'missing' ? 'This no longer exists.' : 'Couldn’t load it.'}</AppText>
    </Sheet>
  );
}
