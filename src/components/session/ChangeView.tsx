import { Pressable, View } from 'react-native';
import type { PlanSnapshot } from '../../data/source';
import type { Phase, Session } from '../../data/types';
import { formatDayShort, weekdayLong, weekdayShort } from '../../lib/dates';
import {
  changeCheck,
  chooseWhat,
  moveDays,
  presetsFor,
  sameSteps,
  whatOptions,
  type Draft,
} from '../../lib/change';
import { totalMinutes } from '../../lib/shape';
import { space } from '../../theme';
import { AppText, MonoLabel } from '../AppText';
import { CheckList } from '../CheckList';
import { Chip } from '../Pill';
import { ChipRow, Section, SwitchRow } from '../Sheet';

/** The change sheet (canvas: "Change session"): when, what, how much, skip, and the week check. */
export function ChangeView({
  session,
  draft,
  setDraft,
  data,
  monday,
  today,
  phase,
  onEditSteps,
}: {
  session: Session;
  draft: Draft;
  setDraft: (d: Draft) => void;
  data: PlanSnapshot;
  monday: string;
  today: string;
  phase: Phase | undefined;
  onEditSteps: () => void;
}) {
  const types = data.activityTypes;
  const options = whatOptions(session, types);
  const activity = types[draft.activityTypeId];
  const presets = activity?.sportBucket && !activity.creditMinutes ? presetsFor(activity.sportBucket, draft.sessionType) : [];
  const draftMinutes = draft.steps ? Math.round(totalMinutes(draft.steps)) : 0;
  const ownLength = draft.steps && !presets.some((p) => sameSteps(p.steps, draft.steps));
  const isRest = draft.sessionType === 'rest';
  const lines = changeCheck(session, draft, {
    monday,
    today,
    week: data.sessions,
    original: data.original,
    activityTypes: types,
    phase,
  });
  const days = moveDays(session, monday, today);

  return (
    <>
      <View>
        <MonoLabel small>{formatDayShort(session.date)}</MonoLabel>
        <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
          {session.sessionType === 'rest'
            ? 'Change rest day'
            : `Change ${types[session.activityTypeId]?.creditMinutes ? session.title : session.title.toLowerCase()}`}
        </AppText>
      </View>

      {days.length > 0 && (
        <Section title="When">
          <ChipRow label="Move to">
            {days.map((d) => (
              <Chip
                key={d}
                label={`${weekdayShort(d)} ${Number(d.slice(8, 10))}`}
                selected={draft.date === d}
                onPress={() => setDraft({ ...draft, date: draft.date === d ? session.date : d })}
              />
            ))}
          </ChipRow>
          {session.source === 'generated' && (
            <SwitchRow
              label={`Apply to future ${weekdayLong(session.date)}s`}
              value={draft.applyToFuture}
              onChange={(v) => setDraft({ ...draft, applyToFuture: v })}
            />
          )}
        </Section>
      )}

      <Section title="What">
        <ChipRow label="Session type">
          {options.map((o) => {
            const selected = o.activityTypeId === draft.activityTypeId && o.sessionType === draft.sessionType;
            const current = o.activityTypeId === session.activityTypeId && o.sessionType === session.sessionType;
            return (
              <Chip
                key={o.key}
                label={o.label}
                selected={selected}
                dashed={current && !selected}
                onPress={() => setDraft(chooseWhat(draft, o, session, types))}
              />
            );
          })}
        </ChipRow>
      </Section>

      {!isRest && (
        <Section
          title="How much"
          action={
            draft.steps ? (
              <Pressable accessibilityRole="button" onPress={onEditSteps} hitSlop={10}>
                <AppText variant="small">Edit steps</AppText>
              </Pressable>
            ) : undefined
          }
        >
          {presets.length > 0 ? (
            <ChipRow label="Duration">
              {presets.map((p) => (
                <Chip
                  key={p.label}
                  label={p.label}
                  selected={sameSteps(p.steps, draft.steps)}
                  onPress={() => setDraft({ ...draft, steps: p.steps })}
                />
              ))}
              {ownLength && <Chip label={`${draftMinutes} min`} selected />}
            </ChipRow>
          ) : (
            <AppText variant="small" tone="muted">
              {activity?.creditMinutes ? 'Set by the class. Edit what it counts as from the session.' : `${draftMinutes} min`}
            </AppText>
          )}
        </Section>
      )}

      {!isRest && session.status !== 'done' && (
        <View style={{ borderTopWidth: 0, gap: space[1] }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: draft.skip }}
            onPress={() => setDraft({ ...draft, skip: !draft.skip })}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <AppText tone={draft.skip ? 'ink' : 'muted'}>
              {draft.skip ? (session.status === 'skipped' ? 'Skipped. Tap to plan it again' : 'Skipping this session') : 'Skip this session'}
            </AppText>
          </Pressable>
          {draft.skip && session.isAnchor && session.status !== 'skipped' && (
            <SwitchRow
              label="Make it up later this week"
              value={draft.makeUp}
              onChange={(v) => setDraft({ ...draft, makeUp: v })}
            />
          )}
        </View>
      )}

      <CheckList lines={lines} />
    </>
  );
}
