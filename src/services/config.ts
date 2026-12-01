/**
 * Runtime configuration from `EXPO_PUBLIC_*` environment variables (see
 * `.env.example`). Every integration is optional: without a Mapbox token the
 * builder draws straight lines between points, and without Supabase the app
 * runs fully offline with on-device leaderboards.
 */
export const config = {
  mapboxToken: process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '',
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  /** Public web address for partner links, e.g. https://pacenote.app (optional). */
  linkBase: process.env.EXPO_PUBLIC_LINK_BASE ?? '',
};

export const hasMapbox = config.mapboxToken.startsWith('pk.');
// Only a real web address counts, so placeholder text in .env can't crash startup.
export const hasBackend = /^https?:\/\/[^\s]+$/.test(config.supabaseUrl) && config.supabaseAnonKey.length > 20;
