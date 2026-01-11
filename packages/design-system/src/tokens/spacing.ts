/**
 * Commune Spacing System
 *
 * 4px base unit scale for consistent rhythm.
 * Generous spacing for breathing room (follows frontend-design skill).
 */

export const spacing = {
  px: '1px',
  0: '0',
  0.5: '0.125rem',
  1: '0.25rem',
  1.5: '0.375rem',
  2: '0.5rem',
  2.5: '0.625rem',
  3: '0.75rem',
  3.5: '0.875rem',
  4: '1rem',
  5: '1.25rem',
  6: '1.5rem',
  7: '1.75rem',
  8: '2rem',
  9: '2.25rem',
  10: '2.5rem',
  11: '2.75rem',
  12: '3rem',
  14: '3.5rem',
  16: '4rem',
  20: '5rem',
  24: '6rem',
  28: '7rem',
  32: '8rem',
  36: '9rem',
  40: '10rem',
} as const;

// Semantic spacing for common patterns
export const layoutSpacing = {
  // Page-level
  pageGutter: spacing[6],
  pagePadding: spacing[8],
  sectionGap: spacing[12],

  // Component-level
  componentGap: spacing[4],
  cardPadding: spacing[5],
  panelPadding: spacing[4],

  // Inline
  inlineGap: spacing[2],
  stackGap: spacing[3],

  // Buttons
  buttonPaddingX: spacing[4],
  buttonPaddingY: spacing[2],
  buttonGap: spacing[2],

  // Inputs
  inputPaddingX: spacing[3],
  inputPaddingY: spacing[2],

  // List items
  listItemGap: spacing[1],
  listItemPadding: spacing[2],
} as const;

// Border radius scale
export const radii = {
  none: '0',
  sm: '0.25rem',
  default: '0.5rem',
  md: '0.625rem',
  lg: '0.75rem',
  xl: '1rem',
  '2xl': '1.5rem',
  full: '9999px',
} as const;

// Z-index scale
export const zIndex = {
  base: 0,
  dropdown: 1000,
  sticky: 1100,
  modal: 1200,
  popover: 1300,
  tooltip: 1400,
  toast: 1500,
} as const;

// Shadows
export const shadows = {
  sm: '0 1px 2px 0 rgb(0 0 0 / 0.25)',
  default: '0 1px 3px 0 rgb(0 0 0 / 0.3), 0 1px 2px -1px rgb(0 0 0 / 0.3)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.3), 0 2px 4px -2px rgb(0 0 0 / 0.3)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.3), 0 4px 6px -4px rgb(0 0 0 / 0.3)',
  xl: '0 20px 25px -5px rgb(0 0 0 / 0.3), 0 8px 10px -6px rgb(0 0 0 / 0.3)',
  inner: 'inset 0 2px 4px 0 rgb(0 0 0 / 0.2)',
  none: 'none',
} as const;

export type Spacing = typeof spacing;
export type LayoutSpacing = typeof layoutSpacing;
export type Radii = typeof radii;
export type ZIndex = typeof zIndex;
export type Shadows = typeof shadows;
