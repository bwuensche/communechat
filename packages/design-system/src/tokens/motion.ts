/**
 * Commune Motion System
 *
 * Philosophy (from frontend-design skill):
 * - High-impact moments over scattered micro-interactions
 * - CSS-only where possible for performance
 * - Staggered reveals for page loads
 * - Surprising hover states
 */

export const durations = {
  instant: '0ms',
  fast: '100ms',
  normal: '200ms',
  slow: '300ms',
  slower: '500ms',
  slowest: '700ms',
} as const;

export const easings = {
  // Standard easings
  linear: 'linear',
  ease: 'ease',
  easeIn: 'ease-in',
  easeOut: 'ease-out',
  easeInOut: 'ease-in-out',

  // Custom curves for distinctive feel
  smooth: 'cubic-bezier(0.4, 0, 0.2, 1)',
  snappy: 'cubic-bezier(0.2, 0, 0, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  bounce: 'cubic-bezier(0.68, -0.55, 0.265, 1.55)',
  dramatic: 'cubic-bezier(0.7, 0, 0.3, 1)',
} as const;

// Pre-composed transitions for common patterns
export const transitions = {
  // UI interactions
  hover: {
    duration: durations.fast,
    easing: easings.smooth,
    css: `${durations.fast} ${easings.smooth}`,
  },
  focus: {
    duration: durations.fast,
    easing: easings.easeOut,
    css: `${durations.fast} ${easings.easeOut}`,
  },
  active: {
    duration: durations.instant,
    easing: easings.linear,
    css: `${durations.instant} ${easings.linear}`,
  },

  // Content changes
  appear: {
    duration: durations.normal,
    easing: easings.easeOut,
    css: `${durations.normal} ${easings.easeOut}`,
  },
  disappear: {
    duration: durations.fast,
    easing: easings.easeIn,
    css: `${durations.fast} ${easings.easeIn}`,
  },

  // Layout changes
  expand: {
    duration: durations.slow,
    easing: easings.snappy,
    css: `${durations.slow} ${easings.snappy}`,
  },
  collapse: {
    duration: durations.normal,
    easing: easings.smooth,
    css: `${durations.normal} ${easings.smooth}`,
  },

  // Page transitions
  pageEnter: {
    duration: durations.slower,
    easing: easings.dramatic,
    css: `${durations.slower} ${easings.dramatic}`,
  },
  pageExit: {
    duration: durations.normal,
    easing: easings.easeIn,
    css: `${durations.normal} ${easings.easeIn}`,
  },
} as const;

// Animation keyframes as CSS strings for use in @keyframes
export const keyframes = {
  fadeIn: `
    from { opacity: 0; }
    to { opacity: 1; }
  `,
  fadeOut: `
    from { opacity: 1; }
    to { opacity: 0; }
  `,
  slideInFromBottom: `
    from { transform: translateY(16px); opacity: 0; }
    to { transform: translateY(0); opacity: 1; }
  `,
  slideInFromTop: `
    from { transform: translateY(-16px); opacity: 0; }
    to { transform: translateY(0); opacity: 1; }
  `,
  slideInFromRight: `
    from { transform: translateX(16px); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
  `,
  slideInFromLeft: `
    from { transform: translateX(-16px); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
  `,
  scaleIn: `
    from { transform: scale(0.95); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  `,
  scaleOut: `
    from { transform: scale(1); opacity: 1; }
    to { transform: scale(0.95); opacity: 0; }
  `,
  pulse: `
    0%, 100% { opacity: 1; }
    50% { opacity: 0.5; }
  `,
  spin: `
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  `,
  shake: `
    0%, 100% { transform: translateX(0); }
    25% { transform: translateX(-4px); }
    75% { transform: translateX(4px); }
  `,
} as const;

export type Durations = typeof durations;
export type Easings = typeof easings;
export type Transitions = typeof transitions;
export type Keyframes = typeof keyframes;
