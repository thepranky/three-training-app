import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText, MonoLabel } from '../components/AppText';
import { EffortPicker } from '../components/EffortPicker';
import { StepperRow } from '../components/NumberStepper';
import { Chip, Pill } from '../components/Pill';
import { ChipRow, Section, Sheet } from '../components/Sheet';
import { TextField } from '../components/TextField';
import { addManualWorkout } from '../data/progress';
import type { IsoDate, SportBucket } from '../data/types';
import { addDays, toIsoDate, weekdayShort } from '../lib/dates';
import { space } from '../theme';

// Log, "Add manually": a workout Apple Health didn't record (brief: "Swim pace comes from the
// Apple Watch or manual entry"). It's matched to that day's plan like a synced one.
// Not drawn on the canvas; built from the change sheet's parts.

const SPORTS: { value: SportBucket; label: string; noun: string }[] = [
  { value: 'swim', label: 'Swim', noun: 'swim' },
  { value: 'bike', label: 'Bike', noun: 'ride' },
  { value: 'run', label: 'Run', noun: 'run' },
  { value: 'strength', label: 'Strength', noun: 'strength session' },
];

/** Starting distances, and steps: swims in metres, rides and runs in kilometres. */
const DISTANCE = {
  swim: { start: 1500, step: 50, max: 10_000, format: (m: number) => `${m.toLocaleString('en-GB')} m` },
  bike: { start: 30_000, step: 1000, max: 300_000, format: (m: number) => `${m / 1000} km` },
  run: { start: 8000, step: 500, max: 50_000, format: (m: number) => `${m / 1000} km` },
} as const;

export default function AddWorkoutSheet() {
  const today = toIsoDate(new Date());
  const [date, setDate] = useState<IsoDate>(today);
  const [sport, setSport] = useState<SportBucket>('swim');
  const [minutes, setMinutes] = useState(45);
  const [distance, setDistance] = useState<Record<'swim' | 'bike' | 'run', number>>({
    swim: DISTANCE.swim.start,
    bike: DISTANCE.bike.start,
    run: DISTANCE.run.start,
  });
  const [effort, setEffort] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/log'));
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const noun = SPORTS.find((s) => s.value === sport)?.noun ?? sport;

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await addManualWorkout(
        { date, sport, durationMin: minutes, distanceM: sport === 'strength' ? null : distance[sport] },
        effort,
        note.trim(),
      );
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
            <Pill label={busy ? 'Adding' : `Add ${noun}`} onPress={() => !busy && add()} style={{ flex: 2, minHeight: 52 }} />
          </View>
        </View>
      }
    >
      <View>
        <MonoLabel small>Log</MonoLabel>
        <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
          Add a workout
        </AppText>
        <AppText variant="small" tone="muted" style={{ marginTop: 6 }}>
          For one Apple Health didn’t record. It completes that day’s session if one fits.
        </AppText>
      </View>

      <Section title="When">
        <ChipRow label="Day">
          {days.map((d) => (
            <Chip key={d} label={d === today ? 'Today' : `${weekdayShort(d)} ${Number(d.slice(8, 10))}`} selected={d === date} onPress={() => setDate(d)} />
          ))}
        </ChipRow>
      </Section>

      <Section title="What">
        <ChipRow label="Sport">
          {SPORTS.map((s) => (
            <Chip key={s.value} label={s.label} selected={s.value === sport} onPress={() => setSport(s.value)} />
          ))}
        </ChipRow>
      </Section>

      <Section title="How much">
        <StepperRow label="Time" value={minutes} step={5} min={5} max={600} format={(v) => `${v} min`} onChange={setMinutes} />
        {sport !== 'strength' && (
          <StepperRow
            label="Distance"
            value={distance[sport]}
            step={DISTANCE[sport].step}
            min={DISTANCE[sport].step}
            max={DISTANCE[sport].max}
            format={DISTANCE[sport].format}
            onChange={(v) => setDistance({ ...distance, [sport]: v })}
          />
        )}
      </Section>

      <EffortPicker value={effort} onChange={setEffort} />
      <View style={{ gap: space[2] }}>
        <AppText>Note</AppText>
        <TextField value={note} onChangeText={setNote} placeholder="How it went" accessibilityLabel="Note" multiline />
      </View>
    </Sheet>
  );
}
