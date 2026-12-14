import { Inter_300Light, Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { useFonts } from 'expo-font';
import { Stack, type NativeStackNavigationOptions } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuth } from '../data/auth';
import { useNeedsSetup } from '../data/setup';
import { color, radius } from '../theme';

SplashScreen.preventAutoHideAsync();

// On the web, WHOOP's sign-in runs in a popup that comes back to the app's root; this hands the
// result to the page that opened it and closes the popup. It does nothing otherwise, and on the
// phone the sign-in sheet catches the link itself.
WebBrowser.maybeCompleteAuthSession();

// Session details, changes, Add activity, the predictor's inputs and the Log's sheets open as a bottom sheet over the plan. On the web
// a sheet is its own page, so it gets the ground colour behind it.
const sheet: NativeStackNavigationOptions = {
  presentation: 'formSheet',
  sheetAllowedDetents: [0.6, 1],
  sheetGrabberVisible: true,
  sheetCornerRadius: radius.sheet,
  contentStyle: { backgroundColor: Platform.OS === 'web' ? color.ground : 'transparent' },
};

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Inter_300Light,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  const auth = useAuth();
  const needsSetup = useNeedsSetup(auth.session?.user.id ?? null);
  const inApp = !auth.needsSignIn && !needsSetup;
  const fontsDone = loaded || !!error;

  useEffect(() => {
    if (fontsDone && auth.ready) SplashScreen.hideAsync();
  }, [fontsDone, auth.ready]);

  if (!fontsDone || !auth.ready) return null;

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.ground } }}>
        <Stack.Protected guard={inApp}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="session/[id]" options={sheet} />
          <Stack.Screen name="add" options={sheet} />
          <Stack.Screen name="predictor" options={sheet} />
          <Stack.Screen name="rate" options={sheet} />
          <Stack.Screen name="add-workout" options={sheet} />
          <Stack.Screen name="changes" options={sheet} />
          <Stack.Screen name="preferences" options={sheet} />
          <Stack.Screen name="oauth/consent" />
          <Stack.Screen name="workout/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={!auth.needsSignIn && needsSetup}>
          <Stack.Screen name="connect" />
        </Stack.Protected>
        <Stack.Protected guard={auth.needsSignIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
    </SafeAreaProvider>
  );
}
