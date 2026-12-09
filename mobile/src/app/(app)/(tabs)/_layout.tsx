import { Tabs } from 'expo-router/js-tabs';

import { Icon, type IconName } from '@/components/Icon';
import { useAuthStore } from '@/store/auth';
import { colors, fontFamilies } from '@/theme';

function tabIcon(name: IconName) {
  function TabIcon({ color }: { color: unknown }) {
    return <Icon name={name} size={24} color={String(color)} strokeWidth={2} />;
  }
  return TabIcon;
}

export default function TabsLayout() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.textPrimary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontFamily: fontFamilies.bold, fontSize: 12 },
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.stitch,
          borderTopWidth: 1.5,
        },
        sceneStyle: { backgroundColor: colors.background },
      }}>
      <Tabs.Screen name="home" options={{ title: 'Home', tabBarIcon: tabIcon('home') }} />
      <Tabs.Screen name="exams" options={{ title: 'Exams', tabBarIcon: tabIcon('book') }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress', tabBarIcon: tabIcon('chart') }} />
      <Tabs.Screen name="mistakes" options={{ title: 'Mistakes', tabBarIcon: tabIcon('alert') }} />
      <Tabs.Screen name="admin" options={{ title: 'Admin', tabBarIcon: tabIcon('shield'), href: isAdmin ? undefined : null }} />
    </Tabs>
  );
}
