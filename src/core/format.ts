export type Units = 'metric' | 'imperial';

/** 83456 → "1:23.45"; 9456 → "9.45". */
export function formatTime(ms: number, decimals = 2): string {
  if (!Number.isFinite(ms) || ms < 0) return '--:--';
  // Count whole display units (e.g. hundredths) in integers, so 2030 ms is
  // "2.03" rather than "2.02" from floating-point rounding.
  const factor = 10 ** decimals;
  const units = Math.floor((ms * factor) / 1000 + 1e-9);
  const minutes = Math.floor(units / (60 * factor));
  const s = ((units - minutes * 60 * factor) / factor).toFixed(decimals);
  if (minutes === 0) return s;
  return `${minutes}:${s.padStart(decimals > 0 ? decimals + 3 : 2, '0')}`;
}

/** +1234 → "+1.23", -560 → "−0.56". */
export function formatDelta(ms: number): string {
  const sign = ms > 0 ? '+' : ms < 0 ? '−' : '±';
  return `${sign}${(Math.abs(ms) / 1000).toFixed(2)}`;
}

export function formatSpeed(mps: number, units: Units): { value: string; unit: string } {
  const v = units === 'metric' ? mps * 3.6 : mps * 2.236936;
  return { value: Math.max(0, Math.round(v)).toString(), unit: units === 'metric' ? 'km/h' : 'mph' };
}

export function formatDistance(meters: number, units: Units): string {
  if (units === 'metric') {
    return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(meters < 10000 ? 2 : 1)} km`;
  }
  const miles = meters / 1609.344;
  return miles < 0.1 ? `${Math.round(meters * 3.28084)} ft` : `${miles.toFixed(miles < 10 ? 2 : 1)} mi`;
}

export function formatRelative(ts: number, now = Date.now()): string {
  const s = Math.round((now - ts) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}
