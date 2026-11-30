import { localFrame } from './geo';
import type { LngLat } from './types';

type XY = [number, number];

/** Builds a polyline from straight and arc pieces in a metric frame. */
export class PathBuilder {
  private pts: XY[] = [[0, 0]];
  /** Heading in degrees, 0 = north, clockwise. */
  private heading = 0;

  constructor(heading = 0) {
    this.heading = heading;
  }

  private get last(): XY {
    return this.pts[this.pts.length - 1];
  }

  straight(length: number, step = 5) {
    const rad = (this.heading * Math.PI) / 180;
    const [x0, y0] = this.last;
    for (let d = step; d <= length + 1e-9; d += step) {
      this.pts.push([x0 + Math.sin(rad) * d, y0 + Math.cos(rad) * d]);
    }
    return this;
  }

  /** Arc turning `angle` degrees (positive = right) with `radius` metres. */
  arc(angle: number, radius: number, step = 3) {
    const dir = Math.sign(angle);
    const total = (Math.abs(angle) * Math.PI) / 180;
    const steps = Math.max(2, Math.ceil((total * radius) / step));
    const h0 = (this.heading * Math.PI) / 180;
    const [x0, y0] = this.last;
    // Centre of the turning circle is to the right (dir>0) or left.
    const cx = x0 + Math.sin(h0 + (dir * Math.PI) / 2) * radius;
    const cy = y0 + Math.cos(h0 + (dir * Math.PI) / 2) * radius;
    const startAngle = Math.atan2(x0 - cx, y0 - cy);
    for (let i = 1; i <= steps; i++) {
      const a = startAngle + (dir * total * i) / steps;
      this.pts.push([cx + Math.sin(a) * radius, cy + Math.cos(a) * radius]);
    }
    this.heading = (this.heading + angle + 360) % 360;
    return this;
  }

  /** Converts the metric path to coordinates around `origin`. */
  build(origin: LngLat): LngLat[] {
    const frame = localFrame(origin);
    return this.pts.map((p) => frame.toLngLat(p));
  }
}

/**
 * A mountain-pass shaped sample route: fast sweepers, a chicane and three
 * hairpins. Used for the onboarding artwork and the sample-data generator.
 * It is synthetic geometry and does not follow real roads.
 */
export function samplePass(origin: LngLat): LngLat[] {
  return new PathBuilder(30)
    .straight(160)
    .arc(-40, 120)
    .straight(80)
    .arc(55, 70)
    .straight(60)
    .arc(-115, 45)
    .straight(170)
    .arc(178, 22)
    .straight(170)
    .arc(-178, 22)
    .straight(170)
    .arc(178, 22)
    .straight(150)
    .arc(-60, 90)
    .straight(120)
    .arc(35, 140)
    .straight(140)
    .build(origin);
}
