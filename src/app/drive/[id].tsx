import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { Check, Flag, MapPin, Play, RotateCcw, Satellite, Square, Trophy, Volume2, VolumeX, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CalloutBanner, DeltaChip, ProgressRail, SectorChips, SpeedReadout, Stopwatch } from '@/components/drive/Hud';
import { StillTherePrompt } from '@/components/drive/StillTherePrompt';
import { Glass } from '@/components/Glass';
import { MapCanvas } from '@/components/map/MapCanvas';
import type { MapCar } from '@/components/map/types';
import { Button, Chip, HoldToConfirm, IconButton, Segmented } from '@/components/Pressables';
import { Txt } from '@/components/Txt';
import { CalloutEngine, type Callout } from '@/core/callouts';
import { formatDelta, formatDistance, formatSpeed, formatTime } from '@/core/format';
import { bbox, bearing, bearingAlong, cumulativeDistances, haversine, pointAlong } from '@/core/geo';
import { checkPublicReport, findDuplicate, reportBlockMessage, spokenHazards, stillTherePrompt, visibleHazards } from '@/core/hazardRules';
import { simulateDrive } from '@/core/simulate';
import { buildReferenceProfile, progressAtTime, RunTimer, type RunOutcome, type TimerEvent } from '@/core/timing';
import { newHazard } from '@/core/track';
import type { Fix, Hazard, LngLat, Run } from '@/core/types';
import { useHazardArea } from '@/hooks/useHazardArea';
import { answerHazard } from '@/services/hazards';
import { haptics } from '@/services/haptics';
import { newId } from '@/services/ids';
import { useFixStream } from '@/services/location';
import { speech } from '@/services/speech';
import { hazardPrefs, personalBest, useApp } from '@/state/store';
import { colors, radius, space } from '@/theme';
import { motion } from '@/theme/motion';

type Phase = 'briefing' | 'armed' | 'running' | 'finished';
type Mode = 'live' | 'sim';

const CHECKS = [
  'The road is officially closed for this session',
  'Spotters are in position and on comms',
  'Phone is mounted; I will not touch it while driving',
];

export default function DriveScreen() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const track = useApp((s) => s.tracks[id]);
  const runs = useApp((s) => s.runs);
  const hazards = useApp((s) => s.hazards);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const addRun = useApp((s) => s.addRun);
  const addHazard = useApp((s) => s.addHazard);
  const logReport = useApp((s) => s.logReport);

  const [mode, setMode] = useState<Mode>('live');
  const [phase, setPhase] = useState<Phase>('briefing');
  const [checks, setChecks] = useState(CHECKS.map(() => false));
  const [car, setCar] = useState<MapCar | null>(null);
  const [ghost, setGhost] = useState<MapCar | null>(null);
  const [hud, setHud] = useState({ distanceAlong: 0, progress: 0, speed: 0, delta: null as number | null, offset: Infinity, toStart: 0 });
  const [startT, setStartT] = useState(0);
  const [endT, setEndT] = useState<number | undefined>(undefined);
  const [splits, setSplits] = useState<number[]>([]);
  const [lap, setLap] = useState(0);
  const [next, setNext] = useState<Callout | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [result, setResult] = useState<{ outcome: RunOutcome; isPb: boolean; prevBest: number | null } | null>(null);
  const [prompt, setPrompt] = useState<Hazard | null>(null);

  const timer = useRef<RunTimer | null>(null);
  const callouts = useRef<CalloutEngine | null>(null);
  const prevFix = useRef<Fix | null>(null);
  const simTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Public reports made this run (limited per run). */
  const runReports = useRef(0);
  /** Hazards already asked about this session ("Still there?" once each). */
  const asked = useRef(new Set<string>());
  const promptPool = useRef<Hazard[]>([]);
  const promptOpen = useRef(false);

  const cum = useMemo(() => (track ? cumulativeDistances(track.route) : []), [track]);
  const prefs = useMemo(() => hazardPrefs(settings), [settings]);
  // Drawn on the map vs. called out: unconfirmed reports can be shown but silent.
  const live = useMemo(() => visibleHazards(hazards, prefs), [hazards, prefs]);
  const spoken = useMemo(() => spokenHazards(hazards, prefs), [hazards, prefs]);
  const routes = useMemo(() => (track ? [{ id: track.id, coords: track.route, hue: track.hue, active: true }] : []), [track]);
  // Shared hazards along this track: a circle around it, refreshed while open.
  const area = useMemo(() => {
    if (!track || track.route.length === 0) return { center: null as LngLat | null, radius: 0 };
    const b = bbox(track.route);
    const center: LngLat = [(b.minLng + b.maxLng) / 2, (b.minLat + b.maxLat) / 2];
    return { center, radius: Math.max(...track.route.map((p) => haversine(p, center))) + 200 };
  }, [track]);
  useHazardArea(area.center, area.radius);
  const simulated = mode === 'sim';
  const best = useMemo(
    () => (track ? personalBest(runs, track.id, settings.driverName, simulated) : null),
    [runs, track, settings.driverName, simulated],
  );
  const reference = useMemo(() => (track && best ? buildReferenceProfile(track, best.trace) : null), [track, best]);
  const sectorCount = track ? track.gates.filter((g) => g.kind === 'sector').length + 1 : 1;

  useEffect(() => {
    promptPool.current = live;
    promptOpen.current = !!prompt;
  }, [live, prompt]);

  useEffect(() => () => {
    speech.stop();
    if (simTimer.current) clearInterval(simTimer.current);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(t);
  }, [toast]);

  // Park the car at the start line while briefing.
  const parked = useMemo<MapCar | null>(
    () => (track ? { coord: track.route[0], bearing: bearing(track.route[0], track.route[Math.min(3, track.route.length - 1)]) } : null),
    [track],
  );
  const shownCar = phase === 'briefing' ? parked : (car ?? parked);

  const onEvents = useCallback(
    (events: TimerEvent[]) => {
      const t = timer.current;
      if (!t || !track) return;
      for (const e of events) {
        if (e.type === 'start') {
          setPhase('running');
          setStartT(e.t);
          callouts.current?.reset(0);
          haptics.heavy();
          speech.say('Go', true);
        } else if (e.type === 'sector') {
          setSplits([...t.splitsMs]);
          haptics.tap();
          if (e.deltaMs !== null) speech.say(`${e.deltaMs <= 0 ? 'Up' : 'Down'} ${(Math.abs(e.deltaMs) / 1000).toFixed(1)}`);
        } else if (e.type === 'lap') {
          setSplits([...t.splitsMs]);
          setLap(e.lap);
          callouts.current?.reset(0);
          if (t.state === 'running') speech.say(`Lap ${formatTime(e.lapMs, 1)}`);
        } else if (e.type === 'offroute') {
          haptics.warning();
        } else if (e.type === 'finish') {
          setEndT(e.t);
          finish(t);
        }
      }
    },
    // finish is stable for a given track/mode; see below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [track, mode, best],
  );

  const onFix = useCallback(
    (fix: Fix) => {
      const t = timer.current;
      if (!t || !track) return;
      const events = t.push(fix);
      onEvents(events);

      // Smooth heading: follow the road when on it, GPS course otherwise.
      let heading = fix.heading ?? (prevFix.current ? bearing(prevFix.current.coord, fix.coord) : 0);
      if (t.offset < 30) heading = bearingAlong(track.route, cum, Math.min(track.lengthMeters, t.distanceAlong + 10), 20);
      prevFix.current = fix;
      setCar({ coord: fix.coord, bearing: heading });

      if (t.state === 'running' && callouts.current) {
        for (const c of callouts.current.update(t.distanceAlong, t.speed)) {
          if (c.kind !== 'finish') speech.say(c.speech, c.kind === 'hazard');
        }
        setNext(callouts.current.upcoming(1)[0] ?? null);
      } else if (t.state === 'armed' && callouts.current) {
        setNext(callouts.current.upcoming(1)[0] ?? null);
      }

      // Passing another driver's unconfirmed report: ask whether it's still there.
      if (t.state === 'running' && !promptOpen.current) {
        const h = stillTherePrompt(promptPool.current, fix.coord, asked.current);
        if (h) {
          asked.current.add(h.id);
          promptOpen.current = true;
          setPrompt(h);
        }
      }

      if (reference && t.state === 'running') {
        const p = progressAtTime(reference, t.elapsedAt(fix.t));
        if (p !== null) {
          const d = p % track.lengthMeters;
          setGhost({ coord: pointAlong(track.route, cum, d), bearing: bearingAlong(track.route, cum, d, 20) });
        } else setGhost(null);
      }

      setHud({
        distanceAlong: t.distanceAlong,
        progress: t.state === 'armed' ? 0 : t.progress / t.totalDistance,
        speed: t.speed,
        delta: t.liveDelta(fix.t),
        offset: t.offset,
        toStart: haversine(fix.coord, track.gates[0] ? midpoint(track.gates[0].a, track.gates[0].b) : track.route[0]),
      });
    },
    [track, cum, reference, onEvents],
  );

  const permission = useFixStream(mode === 'live' && (phase === 'armed' || phase === 'running'), onFix);

  function finish(t: RunTimer) {
    if (!track) return;
    stopSim();
    const outcome = t.result();
    const prevBest = best?.totalMs ?? null;
    const isPb = outcome.valid && (prevBest === null || outcome.totalMs < prevBest);
    const { coverage: _coverage, ...rest } = outcome;
    const run: Run = { ...rest, id: newId(), trackId: track.id, driverName: settings.driverName, simulated: mode === 'sim' };
    addRun(run);
    setResult({ outcome, isPb, prevBest });
    setPhase('finished');
    setGhost(null);
    haptics.success();
    speech.say(`Finish. ${formatTime(outcome.totalMs, 1)}${isPb ? '. New best' : ''}`, true);
  }

  function stopSim() {
    if (simTimer.current) clearInterval(simTimer.current);
    simTimer.current = null;
  }

  function arm() {
    if (!track) return;
    timer.current = new RunTimer(track, { reference, referenceSplitsMs: best?.splitsMs ?? null });
    callouts.current = new CalloutEngine(track.route, track.notes, spoken, {
      leadSeconds: settings.leadSeconds,
      callDistances: settings.callDistances,
      units: settings.units,
      style: settings.calloutStyle,
    }, track.lengthMeters);
    runReports.current = 0;
    setPrompt(null);
    prevFix.current = null;
    setCar(null);
    setSplits([]);
    setLap(0);
    setStartT(0);
    setEndT(undefined);
    setResult(null);
    setNext(callouts.current.upcoming(1)[0] ?? null);
    setPhase('armed');
    haptics.success();

    if (mode === 'sim') {
      speech.say('Simulation. Stage ahead.');
      const fixes = simulateDrive(track.route, {
        kind: track.kind,
        laps: track.laps,
        hz: 5,
        startTime: Date.now() + 1500,
        seed: Math.floor(Math.random() * 1e6),
      });
      let i = 0;
      simTimer.current = setInterval(() => {
        const now = Date.now();
        while (i < fixes.length && fixes[i].t <= now) onFix(fixes[i++]);
        if (i >= fixes.length) stopSim();
      }, 50);
    } else {
      speech.say('Armed. Cross the start line to begin.');
    }
  }

  function abort() {
    stopSim();
    speech.stop();
    timer.current = null;
    setGhost(null);
    setPrompt(null);
    setPhase('briefing');
  }

  /**
   * One tap marks a hazard where the car is. Live runs report it for everyone
   * (within the limits); simulated positions aren't real, so those stay
   * personal.
   */
  function markHazard() {
    if (!shownCar || !track) return;
    const at = shownCar.coord;
    const extra = { trackId: track.id, reportedBy: settings.driverName, note: 'Marked during a run' };
    if (mode === 'sim') {
      addHazard(newHazard(newId(), 'other', at, extra));
      haptics.warning();
      setToast('Hazard marked just for you (simulation)');
      return;
    }
    const check = checkPublicReport({ at, from: at, log: useApp.getState().reportLog, runCount: runReports.current });
    if (!check.ok) {
      haptics.error();
      setToast(reportBlockMessage(check));
      return;
    }
    const dup = findDuplicate(useApp.getState().hazards, 'other', at);
    if (dup) {
      if (!dup.mine) answerHazard(dup, 'confirm', { share: true });
      haptics.warning();
      setToast(dup.mine ? 'Already marked' : 'Already reported · you confirmed it');
      return;
    }
    addHazard(newHazard(newId(), 'other', at, { ...extra, scope: 'public', status: 'unconfirmed', reportedFrom: at }));
    logReport();
    runReports.current++;
    haptics.warning();
    setToast('Hazard reported · others hear it once confirmed');
  }

  if (!track) {
    return (
      <View style={[styles.root, styles.center]}>
        <Txt variant="headline">Track not found</Txt>
        <Button label="Back" variant="glass" onPress={() => router.back()} style={{ marginTop: space.md }} />
      </View>
    );
  }

  const ready = mode === 'sim' || checks.every(Boolean);
  const lead = callouts.current?.leadFor(hud.speed) ?? 80;
  const distanceToNext = next ? next.distance - hud.distanceAlong : 0;
  const totalLaps = track.kind === 'circuit' ? track.laps : 1;
  // Sector chips show the current lap only.
  const lapIdx = Math.min(lap, totalLaps - 1);
  const first = lapIdx * sectorCount;
  const lapSplits = splits.slice(first, first + sectorCount);
  const sectorTimes = lapSplits.map((ms, i) => ms - (i > 0 ? lapSplits[i - 1] : first > 0 ? splits[first - 1] : 0));
  const sectorDeltas = lapSplits.map((ms, i) => {
    const ref = best?.splitsMs[first + i];
    const refPrev = first + i > 0 ? best?.splitsMs[first + i - 1] : 0;
    const prev = i > 0 ? lapSplits[i - 1] : first > 0 ? splits[first - 1] : 0;
    return ref != null && refPrev != null ? ms - prev - (ref - refPrev) : null;
  });

  return (
    <View style={styles.root}>
      <MapCanvas
        initialCenter={track.route[0]}
        initialZoom={16.5}
        initialPitch={65}
        light={settings.mapLight}
        show3dBuildings={settings.show3dBuildings}
        terrain={settings.terrain}
        routes={routes}
        gates={track.gates}
        hazards={live}
        car={shownCar}
        ghost={ghost}
        chase={phase !== 'briefing'}
        showUser={false}
      />

      {/* Top: close + voice + callout */}
      <View style={[styles.top, { top: insets.top + space.xs }]} pointerEvents="box-none">
        <View style={styles.topRow}>
          {phase === 'briefing' || phase === 'finished' ? (
            <IconButton icon={X} accessibilityLabel="Leave session" onPress={() => router.back()} />
          ) : (
            <View style={{ width: 48 }} />
          )}
          <Glass strong radius={20} style={styles.trackPill}>
            <Txt variant="bodyStrong" numberOfLines={1}>
              {track.name}
            </Txt>
            <Txt variant="caption" style={{ fontSize: 11, lineHeight: 14 }}>
              {mode === 'sim' ? 'Simulation' : permission === 'denied' ? 'Location permission needed' : 'Live GPS'}
              {totalLaps > 1 && phase !== 'briefing' ? ` · Lap ${Math.min(lap + 1, totalLaps)}/${totalLaps}` : ''}
            </Txt>
          </Glass>
          <IconButton
            icon={settings.voiceEnabled ? Volume2 : VolumeX}
            active={settings.voiceEnabled}
            accessibilityLabel={settings.voiceEnabled ? 'Mute callouts' : 'Unmute callouts'}
            onPress={() => updateSettings({ voiceEnabled: !settings.voiceEnabled })}
          />
        </View>
        {phase === 'running' || phase === 'armed' ? (
          <View style={{ marginTop: space.sm }}>
            <CalloutBanner callout={next} distanceTo={distanceToNext} units={settings.units} leadMeters={lead} style={settings.calloutStyle} />
          </View>
        ) : null}
        {prompt && phase === 'running' ? (
          <View style={{ marginTop: space.sm }}>
            <StillTherePrompt
              key={prompt.id}
              hazard={prompt}
              onAnswer={(vote) => {
                // Answers from a simulated drive stay on this phone.
                answerHazard(prompt, vote, { share: mode === 'live' });
                setPrompt(null);
                setToast(vote === 'confirm' ? 'Thanks · confirmed' : 'Thanks · hidden for you');
              }}
              onDismiss={() => setPrompt(null)}
            />
          </View>
        ) : null}
        {toast ? (
          <Animated.View entering={FadeIn} exiting={FadeOut} style={{ alignItems: 'center', marginTop: space.sm }}>
            <Chip label={toast} color={colors.warn} icon={MapPin} />
          </Animated.View>
        ) : null}
      </View>

      {/* Bottom HUD */}
      {phase === 'armed' || phase === 'running' ? (
        <Animated.View entering={motion.panelIn} style={[styles.bottom, { paddingBottom: insets.bottom + space.sm }]}>
          <Glass strong radius={radius.xl} style={styles.hud}>
            <ProgressRail fraction={hud.progress} color={colors.accent} />
            <View style={styles.hudRow}>
              <View style={{ flex: 1 }}>
                {phase === 'armed' ? (
                  <>
                    <Txt variant="label" color={colors.go}>
                      Armed
                    </Txt>
                    <Txt variant="title" style={{ fontSize: 24 }}>
                      Cross the start
                    </Txt>
                    <Txt variant="caption">{formatDistance(hud.toStart, settings.units)} to the line</Txt>
                  </>
                ) : (
                  <>
                    <Stopwatch startT={startT} endT={endT} running />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                      <DeltaChip deltaMs={hud.delta} />
                      {best ? (
                        <Txt variant="caption" color={colors.textFaint}>
                          vs best {formatTime(best.totalMs)}
                        </Txt>
                      ) : null}
                    </View>
                  </>
                )}
              </View>
              <SpeedReadout mps={hud.speed} units={settings.units} />
            </View>
            <View style={styles.hudRow}>
              <SectorChips count={sectorCount} times={sectorTimes} deltas={sectorDeltas} />
            </View>
            <View style={styles.hudRow}>
              <Pressable onPress={markHazard} accessibilityRole="button" accessibilityLabel="Mark a hazard here" style={styles.mark}>
                <MapPin size={18} color={colors.warn} />
                <Txt variant="bodyStrong" color={colors.warn}>
                  Mark hazard
                </Txt>
              </Pressable>
              <Pressable onLongPress={abort} delayLongPress={600} accessibilityRole="button" accessibilityLabel="Hold to end the run" style={styles.end}>
                <Square size={16} color={colors.stop} fill={colors.stop} />
                <Txt variant="bodyStrong" color={colors.stop}>
                  Hold to end
                </Txt>
              </Pressable>
            </View>
          </Glass>
        </Animated.View>
      ) : null}

      {/* Briefing */}
      {phase === 'briefing' ? (
        <Animated.View entering={FadeInUp.duration(450)} exiting={FadeOut.duration(200)} style={[styles.bottom, { paddingBottom: insets.bottom + space.sm }]}>
          <Glass strong radius={radius.xl} style={styles.sheet}>
            <Segmented
              options={[
                { value: 'live', label: 'Live run' },
                { value: 'sim', label: 'Simulate' },
              ]}
              value={mode}
              onChange={setMode}
            />
            {mode === 'live' ? (
              <View style={{ gap: 2 }}>
                <Txt variant="label" style={{ marginBottom: 4 }}>
                  Before every session
                </Txt>
                {CHECKS.map((c, i) => (
                  <Pressable
                    key={c}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: checks[i] }}
                    onPress={() => {
                      haptics.select();
                      setChecks((v) => v.map((x, j) => (i === j ? !x : x)));
                    }}
                    style={styles.check}>
                    <View style={[styles.box, checks[i] && { backgroundColor: colors.go, borderColor: colors.go }]}>
                      {checks[i] ? <Check size={14} color="#03140D" strokeWidth={3.2} /> : null}
                    </View>
                    <Txt variant="caption" color={checks[i] ? colors.text : colors.textDim} style={{ flex: 1 }}>
                      {c}
                    </Txt>
                  </Pressable>
                ))}
              </View>
            ) : (
              <View style={styles.simInfo}>
                <Satellite size={18} color={colors.violet} />
                <Txt variant="caption" style={{ flex: 1 }}>
                  Drives the stage virtually so you can hear the callouts and check the timing from your desk. Simulated runs never
                  reach a leaderboard.
                </Txt>
              </View>
            )}
            <View style={styles.briefStats}>
              <Brief label="Personal best" value={best ? formatTime(best.totalMs) : '—'} />
              <Brief label="Callout lead" value={`${settings.leadSeconds}s`} />
              <Brief label="Hazards" value={String(live.length)} />
            </View>
            {mode === 'live' ? (
              <HoldToConfirm label={ready ? 'Hold to arm timer' : 'Confirm all three checks'} holdingLabel="Arming…" disabled={!ready} variant="go" onConfirm={arm} />
            ) : (
              <Button label="Start simulation" icon={Play} variant="primary" size="lg" onPress={arm} />
            )}
          </Glass>
        </Animated.View>
      ) : null}

      {/* Result */}
      {phase === 'finished' && result ? (
        <Animated.View entering={FadeIn.duration(300)} style={[StyleSheet.absoluteFill, styles.resultScrim]}>
          <ScrollView contentContainerStyle={{ paddingTop: insets.top + 80, paddingBottom: insets.bottom + space.lg, paddingHorizontal: space.md }}>
            <Animated.View entering={motion.cardIn}>
              <Glass strong radius={radius.xl} style={styles.result}>
                {result.isPb ? (
                  <View style={styles.pb}>
                    <Trophy size={16} color={colors.gold} />
                    <Txt variant="label" color={colors.gold}>
                      {result.prevBest === null ? 'First time set' : 'New personal best'}
                    </Txt>
                  </View>
                ) : (
                  <Txt variant="label" align="center">
                    {result.outcome.valid ? 'Run complete' : 'Run not counted'}
                  </Txt>
                )}
                <Txt variant="timer" align="center" style={{ fontSize: 64, lineHeight: 70 }}>
                  {formatTime(result.outcome.totalMs)}
                </Txt>
                {result.prevBest !== null && result.outcome.valid ? (
                  <Txt variant="mono" align="center" color={result.outcome.totalMs <= result.prevBest ? colors.go : colors.stop}>
                    {formatDelta(result.outcome.totalMs - result.prevBest)} vs previous best
                  </Txt>
                ) : null}
                {!result.outcome.valid ? (
                  <View style={styles.reasons}>
                    {result.outcome.invalidReasons.map((r) => (
                      <Chip key={r} label={r} color={colors.stop} />
                    ))}
                  </View>
                ) : null}
                <View style={styles.resultStats}>
                  <Brief label="Top speed" value={`${formatSpeed(result.outcome.maxSpeedMps, settings.units).value} ${formatSpeed(0, settings.units).unit}`} />
                  <Brief label="Average" value={`${formatSpeed(result.outcome.avgSpeedMps, settings.units).value} ${formatSpeed(0, settings.units).unit}`} />
                  <Brief label="Covered" value={`${Math.round(result.outcome.coverage * 100)}%`} />
                </View>
                {result.outcome.splitsMs.length > 1 ? (
                  <View style={{ gap: 6 }}>
                    <Txt variant="label">{track.kind === 'circuit' ? 'Laps' : 'Splits'}</Txt>
                    {(track.kind === 'circuit' ? result.outcome.lapsMs : result.outcome.splitsMs).map((ms, i, arr) => (
                      <Animated.View key={i} entering={FadeInDown.delay(200 + i * 80)} style={styles.splitRow}>
                        <Txt variant="caption">{track.kind === 'circuit' ? `Lap ${i + 1}` : i === arr.length - 1 ? 'Finish' : `Sector ${i + 1}`}</Txt>
                        <Txt variant="mono">{formatTime(track.kind === 'circuit' ? ms : ms - (i > 0 ? arr[i - 1] : 0))}</Txt>
                      </Animated.View>
                    ))}
                  </View>
                ) : null}
                {mode === 'sim' ? (
                  <Txt variant="caption" align="center" color={colors.violet}>
                    Simulated run · saved to your history only
                  </Txt>
                ) : null}
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Button label="Run again" icon={RotateCcw} variant="glass" onPress={() => setPhase('briefing')} style={{ flex: 1 }} />
                  <Button label="Done" icon={Flag} onPress={() => router.back()} style={{ flex: 1 }} />
                </View>
              </Glass>
            </Animated.View>
          </ScrollView>
        </Animated.View>
      ) : null}
    </View>
  );
}

function Brief({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt variant="label" style={{ fontSize: 10 }}>
        {label}
      </Txt>
      <Txt variant="stat" style={{ fontSize: 18 }}>
        {value}
      </Txt>
    </View>
  );
}

function midpoint(a: [number, number], b: [number, number]): [number, number] {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', left: space.md, right: space.md },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  trackPill: { flex: 1, height: 48, justifyContent: 'center', paddingHorizontal: space.md },
  bottom: { position: 'absolute', left: space.sm, right: space.sm, bottom: 0 },
  hud: { padding: space.md, gap: space.sm },
  hudRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  mark: {
    flex: 1,
    height: 52,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    backgroundColor: 'rgba(255,181,71,0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,181,71,0.4)',
  },
  end: {
    flex: 1,
    height: 52,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    backgroundColor: 'rgba(255,77,94,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,77,94,0.35)',
  },
  sheet: { padding: space.md, gap: space.md },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 7 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.strokeStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  simInfo: {
    flexDirection: 'row',
    gap: space.sm,
    padding: space.sm,
    borderRadius: radius.md,
    backgroundColor: 'rgba(124,92,255,0.1)',
    alignItems: 'flex-start',
  },
  briefStats: { flexDirection: 'row', gap: space.sm },
  resultScrim: { backgroundColor: 'rgba(3,5,9,0.72)' },
  result: { padding: space.lg, gap: space.md },
  pb: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  resultStats: { flexDirection: 'row', gap: space.sm },
  splitRow: { flexDirection: 'row', justifyContent: 'space-between' },
});
