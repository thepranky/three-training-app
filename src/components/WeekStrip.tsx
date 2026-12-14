import { View, type ViewStyle } from 'react-native';
import { formatDayShort } from '../lib/dates';
import type { WeekDay } from '../lib/week';
import { color, radius } from '../theme';
import { AppText } from './AppText';

function pillStyle(day: WeekDay): { box: ViewStyle; tone: 'ink' | 'muted' | 'quiet' | 'onSolid' } {
  if (day.isDone) {
    return {
      box: { backgroundColor: color.fillSolid, ...(day.isToday ? { borderWidth: 2, borderColor: color.ink } : {}) },
      tone: 'onSolid',
    };
  }
  if (day.isToday) return { box: { borderWidth: 2, borderColor: color.ink }, tone: 'ink' };
  if (day.isRest) return { box: { borderWidth: 1, borderStyle: 'dashed', borderColor: color.track }, tone: 'quiet' };
  return { box: { borderWidth: 1, borderColor: color.fillLow }, tone: 'muted' };
}

function describe(day: WeekDay): string {
  const state = day.isDone ? 'done' : day.isRest ? 'rest' : 'planned';
  return `${formatDayShort(day.date)}, ${day.codes.join(' and ')}, ${state}${day.isToday ? ', today' : ''}`;
}

/** Seven pills, Monday to Sunday: day letter on top, sport code below. No key or legend. */
export function WeekStrip({ days }: { days: WeekDay[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 5 }}>
      {days.map((day) => {
        const { box, tone } = pillStyle(day);
        return (
          <View
            key={day.date}
            accessible
            accessibilityLabel={describe(day)}
            style={[
              {
                flex: 1,
                height: 112,
                borderRadius: radius.pill,
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: 12,
              },
              box,
            ]}
          >
            <AppText variant="labelSm" tone={tone} style={{ letterSpacing: 0 }}>
              {day.letter}
            </AppText>
            <View style={{ alignItems: 'center' }}>
              {day.codes.map((code, i) => (
                <AppText key={i} variant="labelSm" tone={tone} style={{ letterSpacing: 0 }}>
                  {code}
                </AppText>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
