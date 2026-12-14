// The Supabase client, when the app is configured for a backend (.env.local, see README).
// Without EXPO_PUBLIC_SUPABASE_URL the app runs on sample data instead.
import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { backendSource, sampleSource, type DataSource } from './source';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          // expo-sqlite's localStorage keeps the sign-in on the device.
          storage: localStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
          // The emailed link carries a code that only the device that asked for it can use.
          flowType: 'pkce',
        },
      })
    : null;

// Refresh the sign-in only while the app is in the foreground.
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export const dataSource: DataSource = supabase ? backendSource(supabase) : sampleSource();
