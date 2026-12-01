import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/build/react-navigation/bottom-tabs/types';
import { LinearGradient } from 'expo-linear-gradient';
import { Flag, Map, Plus, User, Users, type LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { haptics } from '@/services/haptics';
import { colors, glow, gradients, space, spring } from '@/theme';

import { Glass } from './Glass';
import { Txt } from './Txt';

const ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  index: { icon: Map, label: 'Map' },
  tracks: { icon: Flag, label: 'Tracks' },
  crew: { icon: Users, label: 'Crew' },
  profile: { icon: User, label: 'You' },
};

export const TAB_BAR_HEIGHT = 68;

/** Floating glass tab bar with a sliding light and a raised build button. */
export function TabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const [width, setWidth] = useState(0);
  const routes = state.routes;
  // Slots: two tabs, the build button, two tabs.
  const slots = routes.length + 1;
  const slotW = width / slots;
  const slotIndex = (i: number) => (i >= 2 ? i + 1 : i);
  const x = useSharedValue(slotIndex(state.index));

  useEffect(() => {
    x.set(withSpring(slotIndex(state.index), spring.snappy));
  }, [state.index, x]);

  const light = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * slotW + slotW / 2 - 22 }] }));

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, space.sm) }]}>
      <View style={styles.shadow}>
        <Glass radius={TAB_BAR_HEIGHT / 2} strong style={styles.bar}>
          <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            {width > 0 ? (
              <Animated.View pointerEvents="none" style={[styles.light, light]}>
                <View style={[styles.lightBar, glow(colors.accent, 14)]} />
              </Animated.View>
            ) : null}
            {routes.map((route, i) => {
              const meta = ICONS[route.name] ?? { icon: Map, label: route.name };
              const focused = state.index === i;
              const Icon = meta.icon;
              const item = (
                <Pressable
                  key={route.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel={meta.label}
                  style={styles.item}
                  onPress={() => {
                    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (!focused && !event.defaultPrevented) {
                      haptics.select();
                      navigateToTab(route.key);
                    }
                  }}>
                  <Icon size={22} color={focused ? colors.text : colors.textFaint} strokeWidth={focused ? 2.4 : 2} />
                  <Txt variant="caption" color={focused ? colors.text : colors.textFaint} style={{ fontSize: 10.5, lineHeight: 13 }}>
                    {meta.label}
                  </Txt>
                </Pressable>
              );
              if (i === 2) return [<BuildButton key="build" />, item];
              return item;
            })}
          </View>
        </Glass>
      </View>
    </View>
  );
}

function BuildButton() {
  const press = useSharedValue(0);
  // Sits in the middle of the bar; dips slightly and turns when pressed.
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: press.value * 2 }, { scale: 1 - press.value * 0.06 }, { rotate: `${press.value * 45}deg` }],
  }));
  return (
    <View style={styles.item}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Build a track"
        onPressIn={() => {
          press.set(withSpring(1, spring.snappy));
          haptics.press();
        }}
        onPressOut={() => press.set(withSpring(0, spring.bouncy))}
        onPress={() => router.push('/builder')}>
        <Animated.View style={[styles.build, { backgroundColor: colors.accentDeep }, glow(colors.accentGlow, 24), style]}>
          <LinearGradient colors={gradients.accent} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.buildFill}>
            <View style={styles.buildBevel} />
            <Plus size={26} color="#FFFFFF" strokeWidth={2.8} />
          </LinearGradient>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.md },
  shadow: { borderRadius: TAB_BAR_HEIGHT / 2 },
  bar: { height: TAB_BAR_HEIGHT },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: '100%' },
  light: { position: 'absolute', top: 0, left: 0, width: 44, alignItems: 'center' },
  lightBar: { width: 28, height: 3, borderRadius: 2, backgroundColor: colors.accent },
  build: { width: 52, height: 52, borderRadius: 18 },
  buildFill: { flex: 1, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  buildBevel: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    borderBottomColor: 'rgba(0,0,0,0.3)',
  },
});
