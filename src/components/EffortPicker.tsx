import { useRef, useState } from 'react';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import { effortAt, effortWord, effortX } from '../lib/effort';
import { color, radius, space } from '../theme';
import { AppText } from './AppText';

const HANDLE = 28;
const TRACK = 6;
/** A sideways drag this long is the slider's; anything else is left to scroll the screen. */
const DRAG_START = 4;

/** RPE 1 to 10 as a slider: drag the handle, or tap anywhere on the track. Saved when let go. */
export function EffortPicker({ value, onChange }: { value: number | null; onChange: (v: number) => void }) {
  const [width, setWidth] = useState(0);
  // The effort under the finger while dragging.
  const [dragging, setDragging] = useState<number | null>(null);
  // Where the finger went down, and whether it has dragged since.
  const start = useRef({ pageX: 0, pageY: 0, x: 0, dragged: false });
  const track = { width, inset: HANDLE / 2 };
  const shown = dragging ?? value;

  const under = (e: GestureResponderEvent) => effortAt(start.current.x + e.nativeEvent.pageX - start.current.pageX, track);
  const set = (v: number) => v !== value && onChange(v);

  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space[3] }}>
        <AppText>How hard did it feel?</AppText>
        <AppText tone={shown ? 'ink' : 'muted'} tabular>
          {shown ? `${shown}, ${effortWord(shown).toLowerCase()}` : 'Not rated'}
        </AppText>
      </View>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponderCapture={(e) => {
          const { pageX, pageY, locationX } = e.nativeEvent;
          start.current = { pageX, pageY, x: locationX, dragged: false };
          return false;
        }}
        onMoveShouldSetResponderCapture={(e) => {
          const dx = Math.abs(e.nativeEvent.pageX - start.current.pageX);
          const dy = Math.abs(e.nativeEvent.pageY - start.current.pageY);
          return dx > DRAG_START && dx > dy;
        }}
        onResponderGrant={(e) => {
          start.current.dragged = true;
          setDragging(under(e));
          return true; // Keeps the screen still while dragging.
        }}
        onResponderMove={(e) => setDragging(under(e))}
        onResponderRelease={(e) => {
          setDragging(null);
          set(under(e));
        }}
        onResponderTerminationRequest={() => false}
        onResponderTerminate={() => setDragging(null)}
      >
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="Effort from 1 to 10"
          accessibilityValue={{ min: 1, max: 10, now: value ?? undefined, text: value ? `${value}, ${effortWord(value)}` : 'Not rated' }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const step = e.nativeEvent.actionName === 'increment' ? 1 : -1;
            set(value ? Math.max(1, Math.min(10, value + step)) : 5);
          }}
          // Browsers also send a press after a drag, and their presses carry no position.
          onPress={() => !start.current.dragged && set(effortAt(start.current.x, track))}
          style={{ height: 52, justifyContent: 'center' }}
        >
          {/* The touch has to land on the slider itself, so its position is measured from the track. */}
          <View pointerEvents="none" style={{ height: TRACK, borderRadius: radius.pill, backgroundColor: color.track }}>
            {shown !== null && (
              <View style={{ height: TRACK, width: effortX(shown, track), borderRadius: radius.pill, backgroundColor: color.fillSolid }} />
            )}
          </View>
          {width > 0 && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: effortX(shown ?? 1, track) - HANDLE / 2,
                width: HANDLE,
                height: HANDLE,
                borderRadius: radius.pill,
                // Hollow until it's rated.
                backgroundColor: shown !== null ? color.ink : color.photoMid,
                borderWidth: shown !== null ? 0 : 2,
                borderColor: color.inkMuted,
              }}
            />
          )}
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <AppText variant="caption" tone="muted">
          Very easy
        </AppText>
        <AppText variant="caption" tone="muted">
          All out
        </AppText>
      </View>
    </View>
  );
}
