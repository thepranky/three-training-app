import { Pressable, View } from 'react-native';
import type { SessionType, Step } from '../../data/types';
import { withLabel } from '../../lib/change';
import { stepsLoad } from '../../lib/load';
import { totalMinutes } from '../../lib/shape';
import { color, space } from '../../theme';
import { AppText, MonoLabel } from '../AppText';
import { GlassCard } from '../GlassCard';
import { NumberStepper } from '../NumberStepper';
import { Separated } from '../Separator';
import { WorkoutShape } from '../WorkoutShape';

const PART_LABEL: Record<Step['part'], string> = { warmup: 'Warm-up', main: 'Main set', cooldown: 'Cool-down' };

/** The step editor. Not drawn on the canvas; built from the design system's parts. */
export function StepsEditor({
  type,
  blocks,
  onChange,
}: {
  type: SessionType;
  blocks: Step[];
  onChange: (blocks: Step[]) => void;
}) {
  const steps = withLabel(type, blocks);
  const set = (i: number, change: Partial<Step>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...change } : b)));
  const remove = (i: number) => onChange(blocks.filter((_, j) => j !== i));
  const addMain = () => {
    const at = blocks.findIndex((b) => b.part === 'cooldown');
    const next: Step = { part: 'main', durationMin: 5, effort: 6 };
    onChange(at === -1 ? [...blocks, next] : [...blocks.slice(0, at), next, ...blocks.slice(at)]);
  };

  return (
    <>
      <View>
        <MonoLabel small>Steps</MonoLabel>
        <AppText variant="heading" accessibilityRole="header" style={{ marginTop: 4 }}>
          {steps.mainLabel}
        </AppText>
        <View style={{ marginTop: 6 }}>
          <Separated
            items={[`${Math.round(totalMinutes(steps))} min`, `Load ${Math.round(stepsLoad(steps))}`]}
            tone="muted"
          />
        </View>
      </View>

      {blocks.length > 0 && (
        <GlassCard size="md">
          <WorkoutShape steps={steps} height={56} />
        </GlassCard>
      )}

      {blocks.map((b, i) => (
        <View key={i} style={{ borderTopWidth: 1, borderTopColor: color.hairline, paddingTop: space[3], gap: space[2] }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <MonoLabel small>{PART_LABEL[b.part]}</MonoLabel>
            {blocks.length > 1 && (
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${PART_LABEL[b.part]} block`} onPress={() => remove(i)} hitSlop={10}>
                <AppText variant="small" tone="muted">
                  Remove
                </AppText>
              </Pressable>
            )}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: space[2] }}>
            <NumberStepper
              label={`${PART_LABEL[b.part]} minutes`}
              value={b.durationMin}
              min={1}
              max={240}
              onChange={(v) => set(i, { durationMin: v })}
              format={(v) => `${v} min`}
            />
            <NumberStepper
              label={`${PART_LABEL[b.part]} effort`}
              value={b.effort}
              min={1}
              max={10}
              onChange={(v) => set(i, { effort: v })}
              format={(v) => `Effort ${v}`}
            />
          </View>
        </View>
      ))}

      <Pressable accessibilityRole="button" onPress={addMain} style={{ minHeight: 44, justifyContent: 'center' }}>
        <AppText>Add a block to the main set</AppText>
      </Pressable>
    </>
  );
}
