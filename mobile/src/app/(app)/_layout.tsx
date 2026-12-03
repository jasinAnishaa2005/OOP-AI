import { Stack } from 'expo-router';

import { colors } from '@/theme';

export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="(tabs)" />
      {/* The exam itself: no swipe-back, so a stray gesture cannot leave a running timer. */}
      <Stack.Screen name="exam/[id]/take" options={{ gestureEnabled: false }} />
    </Stack>
  );
}
