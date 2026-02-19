import { colorPrimitives } from "../tokens/colors";
import type { Theme } from "./types";

export const lightTheme: Theme = {
  name: "light",
  colors: {
    background: {
      base: colorPrimitives.neutral[50],
      elevated: colorPrimitives.neutral[100],
      overlay: colorPrimitives.neutral[200],
      subtle: colorPrimitives.neutral[300],
    },
    text: {
      primary: colorPrimitives.neutral[900],
      secondary: colorPrimitives.neutral[600],
      muted: colorPrimitives.neutral[500],
      inverse: colorPrimitives.neutral[50],
    },
    border: {
      default: colorPrimitives.neutral[300],
      subtle: colorPrimitives.neutral[200],
      strong: colorPrimitives.neutral[400],
    },
    interactive: {
      default: colorPrimitives.primary[500],
      hover: colorPrimitives.primary[400],
      active: colorPrimitives.primary[600],
      muted: colorPrimitives.primary[100],
    },
  },
};
