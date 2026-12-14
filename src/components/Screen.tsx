import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PhotoSubject } from '../lib/photo';
import { space } from '../theme';
import { AppText } from './AppText';
import { PhotoBackground } from './PhotoBackground';
import { tabBarClearance } from './TabBar';

interface Props {
  /** Screen title in the `title` style; Today has none. */
  title?: string;
  photo?: 'sport' | 'quiet';
  /** What the photo is of; left out, it follows Today. */
  photoSubject?: PhotoSubject | null;
  /** Room at the bottom for the floating tab bar; off for screens outside the tabs. */
  tabBar?: boolean;
  /** Above the title, e.g. the phase and week. */
  eyebrow?: ReactNode;
  /** Beside the title, e.g. the Week/Month switch. */
  titleAccessory?: ReactNode;
  /** `bottom` sits the content low on the screen, within thumb reach, and lifts it above the keyboard. */
  align?: 'top' | 'bottom';
  children?: ReactNode;
}

/** Photo behind, scrolling content in front, room at the bottom for the floating tab bar. */
export function Screen({ title, photo = 'quiet', photoSubject, tabBar = true, eyebrow, titleAccessory, align = 'top', children }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <PhotoBackground variant={photo} subject={photoSubject} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: align === 'bottom' ? 'flex-end' : 'flex-start',
          paddingTop: insets.top + space[5],
          paddingHorizontal: space[5],
          paddingBottom: tabBar ? tabBarClearance(insets.bottom) : insets.bottom + space[6],
          gap: space[3],
        }}
      >
        {title && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <View style={{ gap: space[1] }}>
              {eyebrow}
              <AppText variant="title" accessibilityRole="header">
                {title}
              </AppText>
            </View>
            {titleAccessory}
          </View>
        )}
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
