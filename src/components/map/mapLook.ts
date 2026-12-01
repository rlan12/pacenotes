import type { AtmosphereLayerStyle, HillshadeLayerStyle, StandardStyleConfig } from '@rnmapbox/maps';

/**
 * Pacenote's map look, layered on Mapbox Standard.
 *
 * Standard's colours are base ("albedo") colours that its light presets then
 * light, so one palette serves day, dusk and night. On top of it we add:
 * - hillshade relief, so ridges and valleys read clearly from a chase camera;
 * - a time-of-day haze toward the horizon, which gives distant terrain depth.
 */

export type Preset = 'dawn' | 'day' | 'dusk' | 'night';

/** Fresh, slightly cool palette: soft stone land, sage forests, clear water. */
export const PALETTE: Pick<
  StandardStyleConfig,
  'colorLand' | 'colorGreenspaces' | 'colorWater' | 'colorRoads' | 'colorMotorways' | 'colorBuildings'
> = {
  colorLand: '#E7EAE4',
  colorGreenspaces: '#A9D49A',
  colorWater: '#6FB9EC',
  colorRoads: '#FFFFFF',
  colorMotorways: '#FFD69C',
  colorBuildings: '#E3E6EC',
};

export const HILLSHADE: Record<Preset, HillshadeLayerStyle> = {
  dawn: { hillshadeShadowColor: '#3B3150', hillshadeHighlightColor: '#FFE7CF', hillshadeAccentColor: '#6E5A78', hillshadeExaggeration: 0.55 },
  day: { hillshadeShadowColor: '#2F4A45', hillshadeHighlightColor: '#FFFFFF', hillshadeAccentColor: '#3D5D52', hillshadeExaggeration: 0.5 },
  dusk: { hillshadeShadowColor: '#2A2140', hillshadeHighlightColor: '#FFC9A3', hillshadeAccentColor: '#4A3A5E', hillshadeExaggeration: 0.55 },
  night: { hillshadeShadowColor: '#03060C', hillshadeHighlightColor: '#3A4A66', hillshadeAccentColor: '#0B1220', hillshadeExaggeration: 0.6 },
};

export const ATMOSPHERE: Record<Preset, AtmosphereLayerStyle> = {
  dawn: { color: '#F3D9C9', highColor: '#8FA8D8', horizonBlend: 0.08, spaceColor: '#1B2340', starIntensity: 0.1, range: [1.5, 9] },
  day: { color: '#DCEBFA', highColor: '#5E9EEA', horizonBlend: 0.06, spaceColor: '#AFD3F7', starIntensity: 0, range: [2, 11] },
  dusk: { color: '#E8B8A6', highColor: '#5A4E91', horizonBlend: 0.1, spaceColor: '#141533', starIntensity: 0.25, range: [1.5, 8] },
  night: { color: '#0E1626', highColor: '#1A2647', horizonBlend: 0.12, spaceColor: '#03050B', starIntensity: 0.6, range: [1, 7] },
};

/** Route casing colour per preset: dark enough to frame the line on any ground. */
export const CASING: Record<Preset, string> = {
  dawn: '#1B2340',
  day: '#14233F',
  dusk: '#161634',
  night: '#02050C',
};
