/**
 * Core domain types. Everything in `src/core` is plain TypeScript with no
 * React Native imports so it can be unit-tested and reused on a server.
 *
 * Coordinates follow GeoJSON order: [longitude, latitude].
 */

export type LngLat = [number, number];

/** A single GPS reading. `t` is epoch milliseconds. */
export interface Fix {
  t: number;
  coord: LngLat;
  /** Metres per second, if the device reported it. */
  speed?: number | null;
  /** Horizontal accuracy in metres, if known. */
  accuracy?: number | null;
  /** Course over ground in degrees (0 = north), if known. */
  heading?: number | null;
}

export type GateKind = 'start' | 'finish' | 'startfinish' | 'sector';

/**
 * A timing gate is a line across the road. A car "crosses" the gate when the
 * segment between two consecutive fixes intersects this line while moving in
 * the track's direction of travel.
 */
export interface Gate {
  id: string;
  kind: GateKind;
  /** Left and right ends of the gate line. */
  a: LngLat;
  b: LngLat;
  /** Distance of the gate from the route start, in metres. */
  distance: number;
  /** Direction of travel through the gate, degrees from north. */
  bearing: number;
}

export type TrackKind = 'sprint' | 'circuit';
export type Visibility = 'private' | 'friends' | 'public';

export type TurnDirection = 'left' | 'right';

/**
 * Rally-style corner grade. 1 is the tightest, 6 the fastest. 'hairpin' and
 * 'square' are special shapes; 'kink' is a slight bend that is flat out.
 */
export type TurnGrade = 'hairpin' | 'square' | 1 | 2 | 3 | 4 | 5 | 6 | 'kink';

export type TurnModifier = 'tightens' | 'opens' | 'long' | 'short';

export interface PaceNote {
  id: string;
  /** Distance along the route where the corner begins, metres. */
  distance: number;
  /** Distance along the route where the corner ends, metres. */
  endDistance: number;
  direction: TurnDirection;
  grade: TurnGrade;
  modifiers: TurnModifier[];
  /** Total heading change through the corner, degrees (always positive). */
  angle: number;
  /** Tightest radius through the corner, metres. */
  minRadius: number;
  /** Straight distance to the next note, rounded for calling, metres. */
  distanceToNext?: number;
  /** True when the next corner follows immediately ("into"). */
  into?: boolean;
}

export type HazardType =
  | 'bump'
  | 'pothole'
  | 'gravel'
  | 'debris'
  | 'water'
  | 'crest'
  | 'narrow'
  | 'spotter'
  | 'other';

/** Public reports are shared with other drivers; personal ones stay on this phone. */
export type HazardScope = 'public' | 'personal';
/** A public report is unconfirmed until another driver (or the track owner) confirms it. */
export type HazardStatus = 'unconfirmed' | 'confirmed';
export type HazardVote = 'confirm' | 'clear';

export interface Hazard {
  id: string;
  type: HazardType;
  coord: LngLat;
  note?: string;
  trackId?: string | null;
  reportedAt: number;
  reportedBy?: string;
  confirmations: number;
  /** "It's gone" votes from other drivers. */
  denials: number;
  /** Epoch ms after which the hazard is no longer announced. */
  expiresAt: number;
  scope: HazardScope;
  status: HazardStatus;
  /** Reported by you (on this phone or your account). */
  mine: boolean;
  /** Your answer when asked whether it is still there. */
  myVote?: HazardVote | null;
  /** Where you were when you reported it (public reports only). */
  reportedFrom?: LngLat | null;
  /** Server id once shared. */
  remoteId?: string | null;
}

export interface Track {
  id: string;
  name: string;
  description?: string;
  kind: TrackKind;
  laps: number;
  visibility: Visibility;
  /** User-placed points the route was built from. */
  waypoints: LngLat[];
  /** Full road-snapped geometry. */
  route: LngLat[];
  lengthMeters: number;
  gates: Gate[];
  notes: PaceNote[];
  /** Approximate elevation gain if known (metres). */
  elevationGain?: number;
  authorName: string;
  createdAt: number;
  updatedAt: number;
  /** Set once the track has been synced to the backend. */
  remoteId?: string | null;
  /** Accent hue used for this track's artwork. */
  hue: number;
}

export interface Run {
  id: string;
  trackId: string;
  driverName: string;
  startedAt: number;
  totalMs: number;
  /** Cumulative elapsed time at each sector gate (and at the finish). */
  splitsMs: number[];
  /** Individual lap times for circuits. */
  lapsMs: number[];
  valid: boolean;
  invalidReasons: string[];
  maxSpeedMps: number;
  avgSpeedMps: number;
  /** Simulated runs are never put on leaderboards. */
  simulated: boolean;
  /** Sampled trace for ghost replays (every ~1 s). */
  trace: Fix[];
  remoteId?: string | null;
}
