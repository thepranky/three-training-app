import { View } from 'react-native';
import { formatDayMonth } from '../lib/dates';
import { peakHoursText, type Block } from '../lib/season';
import { space } from '../theme';
import { AppText, MonoLabel } from './AppText';
import { GlassCard } from './GlassCard';
import { Separated } from './Separator';

/** A month of the season that has no sessions yet: what it's for, and how big it gets. */
export function BlockCard({ block }: { block: Block }) {
  const hours = `${block.peak ? 'Up to ' : ''}${peakHoursText(block)} a week`;
  return (
    <GlassCard contentStyle={{ gap: space[3] }}>
      <MonoLabel>Not filled in yet</MonoLabel>
      <View style={{ gap: space[2] }}>
        <AppText variant="heading">{block.name}</AppText>
        <AppText>{block.focus}</AppText>
      </View>
      <Separated items={[`${formatDayMonth(block.start)} to ${formatDayMonth(block.end)}`, hours]} tone="muted" />
    </GlassCard>
  );
}
