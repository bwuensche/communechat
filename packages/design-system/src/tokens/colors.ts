/**
 * Commune Color System
 *
 * Design Philosophy:
 * - Dark-first (chat apps thrive in dark mode)
 * - High contrast for accessibility
 * - Distinctive teal accent palette (avoiding generic purple/blue gradients)
 * - Semantic naming for intentional usage
 */

export const colorPrimitives = {
  // Neutral palette - warm grays with subtle brown undertone
  neutral: {
    50: "#fafaf8",
    100: "#f5f4f0",
    200: "#e8e6e1",
    300: "#d4d1ca",
    400: "#a8a39a",
    500: "#7c7770",
    600: "#5c5852",
    700: "#403d38",
    800: "#2a2825",
    900: "#1a1917",
    950: "#0f0e0d",
  },

  // Primary accent - distinctive teal/cyan
  primary: {
    50: "#eefcfc",
    100: "#d4f6f7",
    200: "#aeedee",
    300: "#76dfe2",
    400: "#38c7cd",
    500: "#1cadb3",
    600: "#1a8a93",
    700: "#1c6f77",
    800: "#1f5a62",
    900: "#1e4b52",
    950: "#0e3137",
  },

  // Semantic colors
  success: {
    50: "#f0fdf4",
    100: "#dcfce7",
    200: "#bbf7d0",
    300: "#86efac",
    400: "#4ade80",
    500: "#22c55e",
    600: "#16a34a",
    700: "#15803d",
    800: "#166534",
    900: "#14532d",
  },

  warning: {
    50: "#fefce8",
    100: "#fef9c3",
    200: "#fef08a",
    300: "#fde047",
    400: "#facc15",
    500: "#eab308",
    600: "#ca8a04",
    700: "#a16207",
    800: "#854d0e",
    900: "#713f12",
  },

  error: {
    50: "#fef2f2",
    100: "#fee2e2",
    200: "#fecaca",
    300: "#fca5a5",
    400: "#f87171",
    500: "#ef4444",
    600: "#dc2626",
    700: "#b91c1c",
    800: "#991b1b",
    900: "#7f1d1d",
  },

  info: {
    50: "#eff6ff",
    100: "#dbeafe",
    200: "#bfdbfe",
    300: "#93c5fd",
    400: "#60a5fa",
    500: "#3b82f6",
    600: "#2563eb",
    700: "#1d4ed8",
    800: "#1e40af",
    900: "#1e3a8a",
  },
} as const;

export const semanticColors = {
  // Background layers (dark theme defaults)
  background: {
    base: colorPrimitives.neutral[950],
    elevated: colorPrimitives.neutral[900],
    overlay: colorPrimitives.neutral[800],
    subtle: colorPrimitives.neutral[700],
  },

  // Text hierarchy
  text: {
    primary: colorPrimitives.neutral[50],
    secondary: colorPrimitives.neutral[400],
    muted: colorPrimitives.neutral[500],
    inverse: colorPrimitives.neutral[950],
  },

  // Border system
  border: {
    default: colorPrimitives.neutral[700],
    subtle: colorPrimitives.neutral[800],
    strong: colorPrimitives.neutral[600],
  },

  // Interactive elements
  interactive: {
    default: colorPrimitives.primary[500],
    hover: colorPrimitives.primary[400],
    active: colorPrimitives.primary[600],
    muted: colorPrimitives.primary[900],
  },

  // Status colors
  status: {
    success: colorPrimitives.success[500],
    warning: colorPrimitives.warning[500],
    error: colorPrimitives.error[500],
    info: colorPrimitives.info[500],
  },
} as const;

export type ColorPrimitives = typeof colorPrimitives;
export type SemanticColors = typeof semanticColors;
