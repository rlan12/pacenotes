import { bearing as bearingOf, destination } from '@/core/geo';
import { isUnconfirmed } from '@/core/hazardRules';
import type { Gate, Hazard, LngLat } from '@/core/types';
import { colors, hsl } from '@/theme';

import type { MapCar, MapRoute } from './types';

/** GeoJSON builders shared by the native map and the web preview. */

type FC = GeoJSON.FeatureCollection;

export function routesFC(routes: MapRoute[]): FC {
  return {
    type: 'FeatureCollection',
    features: routes
      .filter((r) => r.coords.length >= 2)
      .map((r) => ({
        type: 'Feature',
        id: r.id,
        properties: {
          id: r.id,
          active: r.active ? 1 : 0,
          color: hsl(r.hue ?? 215, 95, 62),
        },
        geometry: { type: 'LineString', coordinates: r.coords },
      })),
  };
}

function rect(center: LngLat, along: number, w: number, l: number): GeoJSON.Position[] {
  const front = destination(center, along, l / 2);
  const back = destination(center, (along + 180) % 360, l / 2);
  const ring = [
    destination(front, (along + 90) % 360, w / 2),
    destination(front, (along + 270) % 360, w / 2),
    destination(back, (along + 270) % 360, w / 2),
    destination(back, (along + 90) % 360, w / 2),
  ];
  return [...ring, ring[0]];
}

export function gateColor(g: Gate) {
  return g.kind === 'start' || g.kind === 'startfinish' ? colors.go : g.kind === 'finish' ? colors.stop : colors.violet;
}

/**
 * Timing gates as extruded 3D arches: two posts and a banner spanning the
 * road, rendered with a fill-extrusion layer so they stand up off the map.
 */
export function gatesFC(gates: Gate[]): FC {
  const features: GeoJSON.Feature[] = [];
  for (const g of gates) {
    const across = bearingOf(g.a, g.b);
    const color = gateColor(g);
    const postH = g.kind === 'sector' ? 4 : 6;
    for (const end of [g.a, g.b]) {
      features.push({
        type: 'Feature',
        properties: { color, height: postH, base: 0 },
        geometry: { type: 'Polygon', coordinates: [rect(end, across, 1.2, 1.2)] },
      });
    }
    const mid: LngLat = [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2];
    const span = Math.max(4, distanceApprox(g.a, g.b));
    features.push({
      type: 'Feature',
      properties: { color, height: postH, base: postH - 1.4 },
      geometry: { type: 'Polygon', coordinates: [rect(mid, (across + 90) % 360, span, 0.6)] },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Painted line on the road under each gate. */
export function gateLinesFC(gates: Gate[]): FC {
  return {
    type: 'FeatureCollection',
    features: gates.map((g) => ({
      type: 'Feature',
      properties: { color: gateColor(g), kind: g.kind },
      geometry: { type: 'LineString', coordinates: [g.a, g.b] },
    })),
  };
}

function distanceApprox(a: LngLat, b: LngLat) {
  const k = 111_320;
  const dx = (b[0] - a[0]) * k * Math.cos((a[1] * Math.PI) / 180);
  const dy = (b[1] - a[1]) * k;
  return Math.hypot(dx, dy);
}

/**
 * How a hazard marker looks: unconfirmed public reports are faded with a
 * "?", personal hazards get a white ring, confirmed ones are solid with "!".
 */
export function hazardLook(h: Hazard): { mark: '!' | '?'; opacity: number; stroke: string } {
  if (isUnconfirmed(h)) return { mark: '?', opacity: 0.55, stroke: '#2A1700' };
  if (h.scope === 'personal') return { mark: '!', opacity: 1, stroke: '#FFFFFF' };
  return { mark: '!', opacity: 1, stroke: '#2A1700' };
}

export function hazardsFC(hazards: Hazard[]): FC {
  return {
    type: 'FeatureCollection',
    features: hazards.map((h) => {
      const look = hazardLook(h);
      return {
        type: 'Feature',
        id: h.id,
        properties: { id: h.id, type: h.type, mark: look.mark, opacity: look.opacity, stroke: look.stroke },
        geometry: { type: 'Point', coordinates: h.coord },
      };
    }),
  };
}

export function waypointsFC(points: LngLat[]): FC {
  return {
    type: 'FeatureCollection',
    features: points.map((p, i) => ({
      type: 'Feature',
      properties: { index: i + 1, role: i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'mid' },
      geometry: { type: 'Point', coordinates: p },
    })),
  };
}

/** A chevron-shaped car marker, extruded into a low 3D wedge. */
export function chevronFC(car: MapCar | null | undefined, length = 9): FC {
  if (!car) return { type: 'FeatureCollection', features: [] };
  const b = car.bearing;
  const tip = destination(car.coord, b, length * 0.6);
  const left = destination(destination(car.coord, (b + 180) % 360, length * 0.4), (b + 270) % 360, length * 0.42);
  const right = destination(destination(car.coord, (b + 180) % 360, length * 0.4), (b + 90) % 360, length * 0.42);
  const notch = destination(car.coord, (b + 180) % 360, length * 0.15);
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [[tip, right, notch, left, tip]] },
      },
    ],
  };
}

export function pointFC(coord: LngLat | null | undefined): FC {
  return {
    type: 'FeatureCollection',
    features: coord ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: coord } }] : [],
  };
}
