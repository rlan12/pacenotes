import { Easing, FadeIn, FadeInDown, FadeInUp, FadeOut, FadeOutUp, LinearTransition, SlideInDown, SlideOutDown } from 'react-native-reanimated';

/**
 * Shared enter / exit motion. Everything settles on a smooth deceleration
 * curve (the one iOS uses for sheets) instead of a spring, so panels arrive
 * firmly without overshooting or bouncing. That matters most on screens used
 * while driving.
 */
const settle = Easing.bezier(0.32, 0.72, 0, 1);

export const motion = {
  /** Bottom sheets and panels sliding up from the edge. */
  sheetIn: SlideInDown.duration(340).easing(settle),
  sheetOut: SlideOutDown.duration(220).easing(Easing.in(Easing.cubic)),
  scrimIn: FadeIn.duration(200),
  scrimOut: FadeOut.duration(180),
  /** HUD panels rising into place. */
  panelIn: FadeInUp.duration(320).easing(settle),
  /** The next-corner banner: quick, so it never lags the callout. */
  calloutIn: FadeInDown.duration(200).easing(settle),
  calloutOut: FadeOutUp.duration(160),
  /** Result cards and other modal content. */
  cardIn: FadeInDown.duration(380).easing(settle),
  /** Size changes inside a panel. */
  layout: LinearTransition.duration(260).easing(settle),
};
