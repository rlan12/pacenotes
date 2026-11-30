import { Platform } from 'react-native';
import {
  SensorType,
  useAnimatedReaction,
  useAnimatedSensor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

const hasSensors = Platform.OS === 'ios' || Platform.OS === 'android';
const follow = { damping: 26, stiffness: 80, mass: 1 };

function useSensorTilt(strength: number) {
  const sensor = useAnimatedSensor(SensorType.GRAVITY, { interval: 32 });
  const base = useSharedValue<{ x: number; y: number } | null>(null);
  const rx = useSharedValue(0);
  const ry = useSharedValue(0);

  useAnimatedReaction(
    () => sensor.sensor.value,
    (g) => {
      // Tilt is relative to how the phone was held when the screen opened,
      // which also makes it independent of platform axis conventions.
      if (!base.value) {
        if (g.x === 0 && g.y === 0) return;
        base.value = { x: g.x, y: g.y };
      }
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      rx.value = withSpring(clamp((g.y - base.value.y) / 4) * strength, follow);
      ry.value = withSpring(clamp((g.x - base.value.x) / 4) * strength, follow);
    },
  );

  return useAnimatedStyle(() => ({
    transform: [{ perspective: 800 }, { rotateX: `${rx.value}deg` }, { rotateY: `${ry.value}deg` }],
  }));
}

function useStaticTilt(_strength: number) {
  return useAnimatedStyle(() => ({ transform: [{ perspective: 800 }] }));
}

/**
 * Parallax tilt driven by how the phone is held, for hero artwork. Uses a
 * static style where motion sensors are unavailable (web).
 */
export const useDeviceTilt: (strength?: number) => ReturnType<typeof useAnimatedStyle> = hasSensors
  ? (strength = 8) => useSensorTilt(strength)
  : (strength = 8) => useStaticTilt(strength);
