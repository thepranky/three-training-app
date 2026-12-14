import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppText } from '../../components/AppText';
import { Pill } from '../../components/Pill';
import { ChangeView } from '../../components/session/ChangeView';
import { CreditEditor, creditFrom, type Credit } from '../../components/session/CreditEditor';
import { DetailView } from '../../components/session/DetailView';
import { StepsEditor } from '../../components/session/StepsEditor';
import { Separated } from '../../components/Separator';
import { Sheet } from '../../components/Sheet';
import { loadLater, saveChange, saveCredit } from '../../data/changes';
import type { Step } from '../../data/types';
import { usePlan, useSession } from '../../data/usePlan';
import { addDays, formatDayShort, mondayOf, toIsoDate } from '../../lib/dates';
import { changeLabel, changeWrites, draftFrom, patchFor, withLabel, type Draft } from '../../lib/change';
import { easySteps } from '../../lib/rules';
import { phaseOn } from '../../lib/plan';
import { space } from '../../theme';

type Mode = 'detail' | 'change' | 'steps' | 'credit';

// The session sheet: details, with "Change session" at the bottom turning it into the change
// sheet (canvas: "Session detail", "Class detail" and "Change session").
export default function SessionSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useSession(id);
  const today = toIsoDate(new Date());
  const session = item.data?.session;
  const monday = mondayOf(session?.date ?? today);
  const week = usePlan(monday, addDays(monday, 6));
  const [mode, setMode] = useState<Mode>('detail');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [stepsDraft, setStepsDraft] = useState<Step[]>([]);
  const [credit, setCredit] = useState<Credit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!item.data || !session) {
    return (
      <Sheet footer={<Pill label="Close" variant="ghost" block onPress={close} />}>
        {item.status === 'loading' && <AppText tone="muted">Loading</AppText>}
        {item.status === 'missing' && <AppText tone="muted">This session no longer exists.</AppText>}
        {item.status === 'error' && (
          <>
            <AppText>Couldn’t load the session.</AppText>
            {item.error && <AppText tone="muted">{item.error}</AppText>}
          </>
        )}
      </Sheet>
    );
  }

  const activity = week.data?.activityTypes[session.activityTypeId] ?? item.data.activity;
  const phase = week.data ? phaseOn(session.date, week.data.phases) : undefined;

  async function run(action: () => Promise<void>, after: Mode) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setMode(after);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const errorText = error && (
    <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
      {error}
    </AppText>
  );

  if (mode === 'change' && draft && week.data) {
    const data = week.data;
    const unchanged = Object.keys(patchFor(session, draft, data.activityTypes)).length === 0;
    const save = () =>
      run(async () => {
        const later = draft.applyToFuture && phase ? await loadLater(addDays(monday, 7), phase.end) : [];
        await saveChange(changeWrites(session, draft, data.sessions, later, data.activityTypes, phase, today));
      }, 'detail');
    return (
      <Sheet
        footer={
          <View style={{ gap: space[2] }}>
            {errorText}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pill label="Cancel" variant="ghost" onPress={() => setMode('detail')} style={{ flex: 1, minHeight: 52 }} />
              <Pill
                label={busy ? 'Saving' : changeLabel(session, draft, data.activityTypes)}
                onPress={() => !busy && !unchanged && save()}
                style={{ flex: 2, minHeight: 52, opacity: unchanged ? 0.5 : 1 }}
              />
            </View>
          </View>
        }
      >
        <ChangeView
          session={session}
          draft={draft}
          setDraft={setDraft}
          data={data}
          monday={monday}
          today={today}
          phase={phase}
          onEditSteps={() => {
            setStepsDraft(draft.steps?.blocks ?? easySteps(30).blocks);
            setMode('steps');
          }}
        />
      </Sheet>
    );
  }

  if (mode === 'steps' && draft) {
    return (
      <Sheet
        footer={
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pill label="Back" variant="ghost" onPress={() => setMode('change')} style={{ flex: 1, minHeight: 52 }} />
            <Pill
              label="Use these steps"
              onPress={() => {
                setDraft({ ...draft, steps: withLabel(draft.sessionType, stepsDraft) });
                setMode('change');
              }}
              style={{ flex: 2, minHeight: 52 }}
            />
          </View>
        }
      >
        <StepsEditor type={draft.sessionType} blocks={stepsDraft} onChange={setStepsDraft} />
      </Sheet>
    );
  }

  if (mode === 'credit' && credit && activity) {
    const save = () =>
      run(
        () =>
          saveCredit(activity.id, {
            isHard: credit.isHard,
            creditMinutes: Object.fromEntries(Object.entries(credit.minutes).filter(([, m]) => m > 0)),
          }),
        'detail',
      );
    return (
      <Sheet
        footer={
          <View style={{ gap: space[2] }}>
            {errorText}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pill label="Cancel" variant="ghost" onPress={() => setMode('detail')} style={{ flex: 1, minHeight: 52 }} />
              <Pill label={busy ? 'Saving' : 'Save'} onPress={() => !busy && save()} style={{ flex: 2, minHeight: 52 }} />
            </View>
          </View>
        }
      >
        <CreditEditor activity={activity} credit={credit} onChange={setCredit} />
      </Sheet>
    );
  }

  const status = session.status === 'done' ? 'Done' : session.status === 'skipped' ? 'Skipped' : null;
  return (
    <Sheet
      footer={
        week.data ? (
          <Pill
            label="Change session"
            block
            onPress={() => {
              setDraft(draftFrom(session));
              setMode('change');
            }}
          />
        ) : undefined
      }
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Separated
          items={[
            formatDayShort(session.date),
            ...(status ? [status] : []),
            ...(session.source === 'me' ? ['Added by you'] : session.source === 'claude' ? ['Added by Claude'] : []),
          ]}
          variant="label"
          tone="muted"
        />
        <Pressable accessibilityRole="button" onPress={close} hitSlop={12}>
          <AppText variant="small" tone="muted">
            Close
          </AppText>
        </Pressable>
      </View>
      <DetailView
        session={session}
        activity={activity}
        workout={item.data.workout}
        onEditCredit={() => {
          if (!activity) return;
          setCredit(creditFrom(activity));
          setMode('credit');
        }}
      />
    </Sheet>
  );
}
