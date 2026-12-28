import { Tabs } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { I, C, type IconName } from '../../src/ui'
const icons: Record<string, IconName> = {
  index: 'file-tray-full-outline',
  tasks: 'checkbox-outline',
  activity: 'notifications-outline',
  account: 'person-outline',
}
export default function Layout() {
  const insets = useSafeAreaInsets()
  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: C.blue,
        tabBarInactiveTintColor: C.muted,
        tabBarStyle: {
          backgroundColor: '#131a23',
          borderTopColor: C.stroke,
          height: 64 + insets.bottom,
          paddingTop: 6,
          paddingBottom: 7 + insets.bottom,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        sceneStyle: { backgroundColor: C.canvas },
        tabBarIcon: ({ color }) => (
          <I
            name={icons[route.name] ?? 'ellipse-outline'}
            color={typeof color === 'string' ? color : C.muted}
            size={22}
          />
        ),
      })}
    >
      <Tabs.Screen name="index" options={{ title: 'Incidents' }} />
      <Tabs.Screen name="tasks" options={{ title: 'My tasks' }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
      <Tabs.Screen name="account" options={{ title: 'Account' }} />
    </Tabs>
  )
}
