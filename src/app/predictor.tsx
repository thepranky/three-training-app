import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { AppText, MonoLabel } from '../components/AppText';
import { StepperRow } from '../components/NumberStepper';
import { Pill } from '../components/Pill';
import { Section, Sheet } from '../components/Sheet';
import { savePredictorSettings } from '../data/progress';
import { usePlan, usePredictorSettings } from '../data/usePlan';
import { addDays, formatDayShort, toIsoDate } from '../lib/dates';
import { formatRaceTime } from '../lib/format';
import {
  MIN_DISTANCE_M,
  TEST_DISTANCE_M,
  WINDOW_DAYS,
  formatClock,
  formatLegTime,
  legOf,
  predict,
  testResults,
  type Leg,
  type LegEstimate,
  type PredictorSettings,
} from '../lib/predictor';
import { space } from '../theme';

// The predictor's inputs (brief: "No recent data for a leg means asking for a manual estimate
// or prompting a simple test"; "T1 and T2 are fixed allowances I can lower as I practise them").
// Not drawn on the canvas; built from the change sheet's parts.
export default function PredictorSheet() {
  const today = toIsoDate(new Date());
  const saved = usePredictorSettings();
  const recent = usePlan(addDays(today, -WINDOW_DAYS), today);
  // The saved inputs until something is changed.
  const [edited, setEdited] = useState<PredictorSettings | null>(null);
  const draft = edited ?? saved.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/progress'));

  const data = recent.data;
  if (!draft || !data?.race) {
    return (
      <Sheet footer={<Pill label="Close" variant="ghost" block onPress={close} />}>
        <AppText tone="muted">{saved.status === 'error' || recent.status === 'error' ? 'Couldn’t load the predictor.' : 'Loading'}</AppText>
      </Sheet>
    );
  }

  const tests = testResults(data.sessions, data.workouts, legOf(data.activityTypes));
  const result = predict(data.race, data.workouts, tests, draft, today);
  const set = (patch: Partial<PredictorSettings>) => setEdited({ ...draft, ...patch });
  const setManual = (patch: Partial<PredictorSettings['manual']>) => set({ manual: { ...draft.manual, ...patch } });

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      await savePredictorSettings(draft);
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
      <View>
        <MonoLabel small>Predicted finish</MonoLabel>
        <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
          {result.prediction ? formatRaceTime(result.prediction.totalMin) : 'What it’s based on'}
        </AppText>
        <AppText variant="small" tone="muted" style={{ marginTop: 6 }}>
          {result.prediction
            ? `Likely ${formatRaceTime(result.prediction.rangeMin[0])} to ${formatRaceTime(result.prediction.rangeMin[1])}. Each leg comes from a test, your recent workouts, or your estimate.`
            : 'Each leg needs a recent test or workout, or your estimate.'}
        </AppText>
      </View>

      <LegSection leg="swim" estimate={result.legs.swim}>
        <ManualStepper
          label="Your swim pace"
          hasData={!!result.legs.swim && result.legs.swim.source !== 'manual'}
          value={draft.manual.swimPer100mS}
          start={120}
          step={5}
          min={60}
          max={240}
          format={(v) => `${formatClock(v)} /100 m`}
          onChange={(v) => setManual({ swimPer100mS: v })}
        />
      </LegSection>

      <LegSection leg="bike" estimate={result.legs.bike}>
        <ManualStepper
          label="Your bike speed"
          hasData={!!result.legs.bike && result.legs.bike.source !== 'manual'}
          value={draft.manual.bikeKmh}
          start={28}
          step={0.5}
          min={15}
          max={45}
          format={(v) => `${v.toFixed(1)} km/h`}
          onChange={(v) => setManual({ bikeKmh: v })}
        />
      </LegSection>

      <LegSection leg="run" estimate={result.legs.run}>
        <ManualStepper
          label="Your run pace"
          hasData={!!result.legs.run && result.legs.run.source !== 'manual'}
          value={draft.manual.runPerKmS}
          start={330}
          step={5}
          min={180}
          max={480}
          format={(v) => `${formatClock(v)} /km`}
          onChange={(v) => setManual({ runPerKmS: v })}
        />
        <StepperRow
          label="Off the bike"
          value={draft.runFatigue}
          step={0.01}
          min={1}
          max={1.3}
          format={(v) => `${Math.round((v - 1) * 100)}% slower`}
          onChange={(v) => set({ runFatigue: Math.round(v * 100) / 100 })}
        />
        <AppText variant="caption" tone="muted">
          How much slower you run after the bike than fresh. Applies to the whole run estimate.
        </AppText>
      </LegSection>

      <Section title="Transitions">
        <StepperRow
          label="T1, swim to bike"
          value={draft.t1Min}
          step={0.5}
          min={0}
          max={15}
          format={(v) => `${v} min`}
          onChange={(v) => set({ t1Min: v })}
        />
        <StepperRow
          label="T2, bike to run"
          value={draft.t2Min}
          step={0.5}
          min={0}
          max={15}
          format={(v) => `${v} min`}
          onChange={(v) => set({ t2Min: v })}
        />
      </Section>
    </Sheet>
  );
}

const NOUN: Record<Leg, string> = { swim: 'swim', bike: 'ride', run: 'run' };
const TITLE: Record<Leg, string> = { swim: 'Swim', bike: 'Bike', run: 'Run' };

/** Round distances as they're said: "400 m", "20 km", "5 km". */
function formatDistance(metres: number, leg: Leg): string {
  return leg === 'swim' ? `${metres} m` : `${metres / 1000} km`;
}

/** Where a leg's estimate comes from, in a sentence. */
function sourceLine(leg: Leg, e: LegEstimate | null): string {
  const shortest = formatDistance(MIN_DISTANCE_M[leg], leg);
  if (!e) return `No ${NOUN[leg]} of ${shortest} or more in the last 8 weeks. Add your estimate, or plan a ${formatDistance(TEST_DISTANCE_M[leg], leg)} test.`;
  if (e.source === 'test') return `From your ${formatDistance(TEST_DISTANCE_M[leg], leg)} test on ${formatDayShort(e.latest as string)}.`;
  if (e.source === 'workouts') {
    return e.count === 1
      ? `From your ${NOUN[leg]} on ${formatDayShort(e.latest as string)}, the only one of ${shortest} or more in 8 weeks.`
      : `From your best ${e.count} ${NOUN[leg]}s of ${shortest} or more in the last 8 weeks.`;
  }
  return `From your estimate, as there’s no ${NOUN[leg]} of ${shortest} or more in the last 8 weeks.`;
}

function LegSection({ leg, estimate, children }: { leg: Leg; estimate: LegEstimate | null; children: ReactNode }) {
  return (
    <Section
      title={TITLE[leg]}
      action={
        estimate ? (
          <AppText variant="small" tabular>
            {formatLegTime(estimate.minutes)}
          </AppText>
        ) : undefined
      }
    >
      <AppText variant="small" tone="muted">
        {sourceLine(leg, estimate)}
      </AppText>
      {children}
    </Section>
  );
}

/** A manual estimate: a button to add one, then a stepper with a way to remove it. */
function ManualStepper({
  label,
  value,
  start,
  hasData,
  onChange,
  ...stepper
}: {
  label: string;
  /** The leg has a test or recent workouts, so the estimate is only a fallback. */
  hasData: boolean;
  value: number | null;
  start: number;
  step: number;
  min: number;
  max: number;
  format: (v: number) => string;
  onChange: (v: number | null) => void;
}) {
  if (value === null) {
    return (
      <Pressable accessibilityRole="button" onPress={() => onChange(start)} style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText variant="small">{hasData ? 'Add an estimate for when there’s no recent data' : 'Add your estimate'}</AppText>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: space[1] }}>
      <StepperRow label={label} value={value} onChange={onChange} {...stepper} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <AppText variant="caption" tone="muted">
          Used only without recent data.
        </AppText>
        <Pressable accessibilityRole="button" onPress={() => onChange(null)} hitSlop={10}>
          <AppText variant="caption">Remove</AppText>
        </Pressable>
      </View>
    </View>
  );
}
