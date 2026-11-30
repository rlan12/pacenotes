import { PathBuilder } from '../shapes';
import type { LngLat } from '../types';

export const ORIGIN: LngLat = [-122.0, 37.0];

/**
 * A short hill-climb style sprint:
 * 300 m straight → right (r=30, 90°) → 200 m → hairpin left (r=12, 180°) → 250 m.
 */
export function sprintRoute(): LngLat[] {
  return new PathBuilder().straight(300).arc(90, 30).straight(200).arc(-180, 12).straight(250).build(ORIGIN);
}

/** A rounded-rectangle circuit, about 1.3 km per lap, driven clockwise. */
export function circuitRoute(): LngLat[] {
  return new PathBuilder()
    .straight(400)
    .arc(90, 40)
    .straight(150)
    .arc(90, 40)
    .straight(400)
    .arc(90, 40)
    .straight(150)
    .arc(90, 40)
    .build(ORIGIN);
}
