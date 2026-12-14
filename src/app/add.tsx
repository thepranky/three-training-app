import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { AppText, MonoLabel } from '../components/AppText';
import { CheckList } from '../components/CheckList';
import { Chip, Pill } from '../components/Pill';
import { ChipRow, Section, Sheet, SwitchRow } from '../components/Sheet';
import { addSession, saveChange } from '../data/changes';
import type { ActivityType, IsoDate, Session } from '../data/types';
import { usePlan } from '../data/usePlan';
import { addDays, formatDayMonth, mondayOf, toIsoDate, weekdayLong, weekdayShort } from '../lib/dates';
import {
  changeCheck,
  chooseWhat,
  draftFrom,
  patchFor,
  presetsFor,
  sameSteps,
  whatOptions,
  type Draft,
} from '../lib/change';
import { phaseOn } from '../lib/plan';
import { easeOffer } from '../lib/rules';
import { space } from '../theme';

// Add activity (brief: "When I add a class, ahead of time…, the app credits it, checks the week").
// Not drawn on the canvas; built from the design system's parts and the change sheet's layout.
export default function AddActivitySheet() {
  const params = useLocalSearchParams<{ date?: string }>();
  const today = toIsoDate(new Date());
  const start = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
  const monday = mondayOf(start);
  const week = usePlan(monday, addDays(monday, 6));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [ease, setEase] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/plan'));

  const data = week.data;
  const rest = data ? Object.values(data.activityTypes).find((a) => a.code === 'REST') : undefined;
  if (!data || !rest) {
    return (
      <Sheet footer={<Pill label="Close" variant="ghost" block onPress={close} />}>
        <AppText tone="muted">{week.status === 'error' ? 'Couldn’t load the week.' : 'Loading'}</AppText>
      </Sheet>
    );
  }

  // The new session is checked as a change to an empty day: a rest placeholder becoming it.
  const date = draft?.date ?? start;
  const placeholder: Session = {
    id: 'new',
    date,
    activityTypeId: rest.id,
    sessionType: 'rest',
    title: 'Rest',
    purpose: '',
    steps: null,
    load: 0,
    isAnchor: false,
    status: date < today ? 'done' : 'planned',
    source: 'me',
  };
  const options = whatOptions(placeholder, data.activityTypes);
  const current = draft ?? draftFrom(placeholder);
  const chosen = current.sessionType !== 'rest';
  const activity: ActivityType | undefined = data.activityTypes[current.activityTypeId];
  const presets = chosen && activity?.sportBucket && !activity.creditMinutes ? presetsFor(activity.sportBucket, current.sessionType) : [];
  const phase = phaseOn(date, data.phases);
  // A hard class takes the place of the week's planned hard session, unless I say not to.
  const offer = chosen && date >= today ? easeOffer({ ...placeholder, ...patchFor(placeholder, current, data.activityTypes) }, data.sessions, data.activityTypes, today) : null;
  // The week check reads as it will be, with that session eased.
  const sessions = data.sessions.map((x) => (offer && ease && x.id === offer.sessionId ? { ...x, ...offer.patch } : x));
  const lines = chosen
    ? changeCheck(placeholder, current, {
        monday,
        today,
        week: [...sessions, placeholder],
        original: data.original,
        activityTypes: data.activityTypes,
        phase,
      })
    : [];
  const busyDay = data.sessions.find((x) => x.date === date && x.sessionType !== 'rest' && x.status !== 'skipped');
  if (chosen && busyDay) lines.push({ kind: 'note', text: `${weekdayLong(date)} also has ${busyDay.title}` });
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const label = chosen ? patchFor(placeholder, current, data.activityTypes).title ?? '' : '';

  async function add() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      // First, so trying again after a failure can't add the class twice.
      if (offer && ease) await saveChange([{ sessionId: offer.sessionId, patch: offer.patch }]);
      const patch = patchFor(placeholder, current, data!.activityTypes);
      const { id: _new, ...base } = placeholder;
      await addSession({ ...base, ...patch, date, status: date < today ? 'done' : 'planned', source: 'me', isAnchor: false });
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
            <Pill
              label={busy ? 'Adding' : chosen ? `Add ${label}` : 'Choose an activity'}
              onPress={() => !busy && add()}
              style={{ flex: 2, minHeight: 52, opacity: chosen ? 1 : 0.5 }}
            />
          </View>
        </View>
      }
    >
      <View>
        <MonoLabel small>
          {formatDayMonth(monday)} to {formatDayMonth(addDays(monday, 6))}
        </MonoLabel>
        <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
          Add activity
        </AppText>
        <AppText variant="small" tone="muted" style={{ marginTop: 6 }}>
          It counts towards the plan, and the week check shows what it changes.
        </AppText>
      </View>

      <Section title="When">
        <ChipRow label="Day">
          {days.map((d: IsoDate) => (
            <Chip
              key={d}
              label={`${weekdayShort(d)} ${Number(d.slice(8, 10))}`}
              selected={date === d}
              onPress={() => setDraft({ ...current, date: d })}
            />
          ))}
        </ChipRow>
      </Section>

      <Section title="What">
        <ChipRow label="Activity">
          {options.map((o) => (
            <Chip
              key={o.key}
              label={o.label}
              selected={o.activityTypeId === current.activityTypeId && o.sessionType === current.sessionType}
              onPress={() => setDraft({ ...chooseWhat(current, o, placeholder, data.activityTypes), date })}
            />
          ))}
        </ChipRow>
      </Section>

      {presets.length > 0 && (
        <Section title="How much">
          <ChipRow label="Duration">
            {presets.map((p) => (
              <Chip
                key={p.label}
                label={p.label}
                selected={sameSteps(p.steps, current.steps)}
                onPress={() => setDraft({ ...current, steps: p.steps })}
              />
            ))}
          </ChipRow>
        </Section>
      )}

      {offer && <SwitchRow label={offer.label} value={ease} onChange={setEase} />}

      <CheckList lines={lines} />
    </Sheet>
  );
}
