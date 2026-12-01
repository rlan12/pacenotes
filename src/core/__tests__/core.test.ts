/// <reference types="jest" />
import { CalloutEngine } from '../callouts';
import { formatDelta, formatTime } from '../format';
import { buildGates, detectCrossing } from '../gates';
import { bearing, cumulativeDistances, destination, haversine, lineLength, projectOntoRoute } from '../geo';
import { generatePaceNotes, noteLabel, noteSpeech } from '../paceNotes';
import { simulateDrive } from '../simulate';
import { buildReferenceProfile, RunTimer, timeAtProgress } from '../timing';
import { createTrack, newHazard } from '../track';
import type { Fix } from '../types';
import { circuitRoute, ORIGIN, sprintRoute } from './fixtures';

describe('geo', () => {
  it('measures distance and bearing', () => {
    expect(haversine([0, 0], [0, 1])).toBeCloseTo(111_195, -1);
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(90, 5);
    const p = destination(ORIGIN, 45, 1000);
    expect(haversine(ORIGIN, p)).toBeCloseTo(1000, 3);
    expect(bearing(ORIGIN, p)).toBeCloseTo(45, 2);
  });

  it('projects onto the right part of a route that doubles back', () => {
    const route = sprintRoute();
    const cum = cumulativeDistances(route);
    // A point on the final straight, which runs parallel to the second straight.
    const onFinal = route[route.length - 10];
    const proj = projectOntoRoute(onFinal, route, cum);
    expect(proj.offset).toBeLessThan(1);
    expect(proj.distance).toBeGreaterThan(cum[cum.length - 1] - 60);
  });
});

describe('pace notes', () => {
  const route = sprintRoute();
  const notes = generatePaceNotes(route);

  it('finds the two corners with the right direction and grade', () => {
    const main = notes.filter((n) => n.grade !== 'kink');
    expect(main).toHaveLength(2);
    expect(main[0].direction).toBe('right');
    expect(main[0].grade).toBe(2); // 30 m radius
    expect(main[0].angle).toBeGreaterThan(75);
    expect(main[0].angle).toBeLessThan(105);
    expect(main[1].direction).toBe('left');
    expect(main[1].grade).toBe('hairpin');
    expect(noteLabel(main[1])).toBe('Hairpin left');
  });

  it('calls the straight between corners', () => {
    expect(notes[0].distanceToNext).toBe(200);
  });

  it('places corners where they are on the road', () => {
    expect(notes[0].distance).toBeGreaterThan(270);
    expect(notes[0].distance).toBeLessThan(310);
  });
});

describe('gates', () => {
  const route = sprintRoute();
  const gates = buildGates(route, 'sprint', 2);

  it('creates start, sector and finish gates in order', () => {
    expect(gates.map((g) => g.kind)).toEqual(['start', 'sector', 'finish']);
    expect(haversine(gates[0].a, gates[0].b)).toBeCloseTo(30, 0);
  });

  it('interpolates the crossing time and ignores reverse crossings', () => {
    const start = gates[0];
    const before: Fix = { t: 1000, coord: destination(ORIGIN, 0, 5) };
    const after: Fix = { t: 2000, coord: destination(ORIGIN, 0, 25) };
    const c = detectCrossing(before, after, start);
    expect(c).not.toBeNull();
    // Gate is ~15 m in: 10 m into a 20 m hop → halfway through the second.
    expect(c!.t).toBeGreaterThan(1400);
    expect(c!.t).toBeLessThan(1600);
    expect(detectCrossing({ ...after, t: 1000 }, { ...before, t: 2000 }, start)).toBeNull();
  });
});

function drive(fixes: Fix[], timer: RunTimer) {
  const events = fixes.flatMap((f) => timer.push(f));
  return events;
}

describe('run timer', () => {
  const sprint = createTrack({
    id: 't1',
    name: 'Test hill',
    kind: 'sprint',
    visibility: 'private',
    waypoints: [],
    route: sprintRoute(),
    authorName: 'tester',
  });

  it('times a clean sprint run', () => {
    const fixes = simulateDrive(sprint.route, { startTime: 0, hz: 1 });
    const timer = new RunTimer(sprint);
    const events = drive(fixes, timer);
    expect(events[0].type).toBe('start');
    expect(events.some((e) => e.type === 'finish')).toBe(true);
    const result = timer.result();
    expect(result.valid).toBe(true);
    expect(result.coverage).toBeGreaterThan(0.95);
    expect(result.splitsMs.length).toBe(sprint.gates.length - 1);
    // Simulated run is a little under a minute; timing should be sane.
    expect(result.totalMs).toBeGreaterThan(20_000);
    expect(result.totalMs).toBeLessThan(90_000);
  });

  it('accepts clean runs across a range of speeds and GPS noise', () => {
    for (const vMax of [18, 25, 36, 45]) {
      for (const seed of [1, 2, 3]) {
        const timer = new RunTimer(sprint);
        drive(simulateDrive(sprint.route, { startTime: 0, hz: 1, vMax, seed, noise: 3 }), timer);
        const r = timer.result();
        expect({ vMax, seed, reasons: r.invalidReasons }).toEqual({ vMax, seed, reasons: [] });
      }
    }
  });

  it('is accurate to a fraction of a second at 1 Hz GPS', () => {
    const fast = simulateDrive(sprint.route, { startTime: 0, hz: 20, noise: 0 });
    const slow = simulateDrive(sprint.route, { startTime: 0, hz: 1, noise: 0 });
    const a = new RunTimer(sprint);
    const b = new RunTimer(sprint);
    drive(fast, a);
    drive(slow, b);
    expect(Math.abs(a.result().totalMs - b.result().totalMs)).toBeLessThan(250);
  });

  it('rejects a run that cuts the course', () => {
    const fixes = simulateDrive(sprint.route, { startTime: 0, hz: 1 });
    // Teleport across the middle third of the course.
    const cut = [...fixes.slice(0, Math.floor(fixes.length / 3)), ...fixes.slice(Math.floor((fixes.length * 2) / 3))];
    const timer = new RunTimer(sprint);
    drive(cut, timer);
    const result = timer.result();
    expect(result.valid).toBe(false);
  });

  it('counts laps on a circuit', () => {
    const circuit = createTrack({
      id: 't2',
      name: 'Loop',
      kind: 'circuit',
      laps: 2,
      visibility: 'private',
      waypoints: [],
      route: circuitRoute(),
      authorName: 'tester',
    });
    const fixes = simulateDrive(circuit.route, { startTime: 0, hz: 2, kind: 'circuit', laps: 2 });
    const timer = new RunTimer(circuit);
    drive(fixes, timer);
    const result = timer.result();
    expect(timer.state).toBe('finished');
    expect(result.lapsMs).toHaveLength(2);
    expect(result.valid).toBe(true);
    expect(Math.abs(result.lapsMs[0] - result.lapsMs[1])).toBeLessThan(result.lapsMs[0] * 0.2);
  });

  it('gives a near-zero live delta against an identical reference', () => {
    const fixes = simulateDrive(sprint.route, { startTime: 0, hz: 1, noise: 0 });
    const ref = buildReferenceProfile(sprint, fixes)!;
    expect(ref).not.toBeNull();
    expect(timeAtProgress(ref, lineLength(sprint.route) / 2)).toBeGreaterThan(0);
    const replay = fixes.map((f) => ({ ...f, t: f.t + 1_000_000 }));
    const timer = new RunTimer(sprint, { reference: ref });
    let maxDelta = 0;
    for (const f of replay) {
      timer.push(f);
      const d = timer.liveDelta(f.t);
      if (d !== null) maxDelta = Math.max(maxDelta, Math.abs(d));
    }
    expect(maxDelta).toBeLessThan(300);
  });
});

describe('callouts', () => {
  const track = createTrack({
    id: 't3',
    name: 'Callouts',
    kind: 'sprint',
    visibility: 'private',
    waypoints: [],
    route: sprintRoute(),
    authorName: 'tester',
  });

  it('announces corners ahead of time, in order, once each', () => {
    const engine = new CalloutEngine(track.route, track.notes, [], { leadSeconds: 4, minLeadMeters: 50 });
    const spoken: string[] = [];
    for (let d = 0; d <= track.lengthMeters; d += 5) {
      for (const c of engine.update(d, 20)) spoken.push(`${Math.round(c.distance - d)}:${c.speech}`);
    }
    const speech = spoken.map((s) => s.split(':')[1]);
    expect(speech[0]).toMatch(/^Right 2/);
    expect(speech).toContain('Hairpin left');
    expect(speech[speech.length - 1]).toBe('Finish');
    // 20 m/s * 4 s = 80 m of warning.
    const lead = Number(spoken[0].split(':')[0]);
    expect(lead).toBeGreaterThan(70);
    expect(lead).toBeLessThanOrEqual(80);
  });

  it('warns about hazards on the line and ignores ones off the road', () => {
    const cum = cumulativeDistances(track.route);
    const onRoad = newHazard('h1', 'bump', track.route[20]);
    const offRoad = newHazard('h2', 'gravel', destination(track.route[40], 270, 200));
    const engine = new CalloutEngine(track.route, track.notes, [onRoad, offRoad]);
    const all: string[] = [];
    for (let d = 0; d <= cum[cum.length - 1]; d += 5) all.push(...engine.update(d, 15).map((c) => c.speech));
    expect(all).toContain('Caution, bump');
    expect(all).not.toContain('Caution, gravel');
  });
});

describe('format', () => {
  it('formats lap times and deltas', () => {
    expect(formatTime(83_456)).toBe('1:23.45');
    expect(formatTime(9_456)).toBe('9.45');
    expect(formatTime(60_000)).toBe('1:00.00');
    // Exact hundredths are not lost to floating-point rounding.
    expect(formatTime(2_030)).toBe('2.03');
    expect(formatTime(8_120)).toBe('8.12');
    expect(formatTime(61_005, 1)).toBe('1:01.0');
    expect(formatDelta(1234)).toBe('+1.23');
    expect(formatDelta(-560)).toBe('−0.56');
  });
});

describe('callout styles', () => {
  const note = (grade: import('../types').TurnGrade, direction: 'left' | 'right' = 'left') => ({
    id: 'n',
    distance: 0,
    endDistance: 40,
    direction,
    grade,
    modifiers: ['tightens' as const],
    angle: 60,
    minRadius: 40,
  });

  it('says every numbered grade three ways', () => {
    const grades = [1, 2, 3, 4, 5, 6] as const;
    expect(grades.map((g) => noteLabel(note(g)))).toEqual(['Left 1', 'Left 2', 'Left 3', 'Left 4', 'Left 5', 'Left 6']);
    expect(grades.map((g) => noteLabel(note(g), 'reversed'))).toEqual(['Left 6', 'Left 5', 'Left 4', 'Left 3', 'Left 2', 'Left 1']);
    expect(grades.map((g) => noteLabel(note(g), 'words'))).toEqual([
      'Left very tight',
      'Left tight',
      'Left hard',
      'Left medium',
      'Left easy',
      'Left flat',
    ]);
  });

  it('keeps special corners the same in every style, and speech matches the label', () => {
    for (const style of ['standard', 'reversed', 'words'] as const) {
      expect(noteLabel(note('hairpin', 'right'), style)).toBe('Hairpin right');
      expect(noteSpeech(note(3), style)).toBe(`${noteLabel(note(3), style)} tightens`);
    }
  });

  it('builds callouts in the chosen style', () => {
    const track = createTrack({ id: 's', name: 'S', kind: 'sprint', visibility: 'private', waypoints: [], route: sprintRoute(), authorName: 'x' });
    const numbers = new CalloutEngine(track.route, track.notes, [], {}, track.lengthMeters).upcoming(1)[0].speech;
    const words = new CalloutEngine(track.route, track.notes, [], { style: 'words' }, track.lengthMeters).upcoming(1)[0].speech;
    expect(numbers).toMatch(/\d/);
    expect(words).toMatch(/flat|easy|medium|hard|tight|Hairpin|Square|Kink/);
    expect(words).not.toMatch(/(Left|Right) \d/);
  });
});
