import { View } from 'react-native';
import { color } from '../theme';
import { AppText } from './AppText';

export interface Stat {
  label: string;
  value: string;
}

/** Two to five metrics in equal columns, --rule borders between columns. */
export function StatRow({ stats }: { stats: Stat[] }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {stats.slice(0, 5).map((s, i) => (
        <View
          key={s.label}
          accessible
          accessibilityLabel={`${s.label} ${s.value}`}
          style={[
            { flex: 1, minWidth: 0 },
            i > 0 && { borderLeftWidth: 1, borderLeftColor: color.rule, paddingLeft: 12 },
          ]}
        >
          <AppText variant="caption" tone="quiet">
            {s.label}
          </AppText>
          <AppText variant="body">{s.value}</AppText>
        </View>
      ))}
    </View>
  );
}
