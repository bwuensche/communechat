import { colorPrimitives } from '../tokens/colors';
import type { Theme } from './types';

export const darkTheme: Theme = {
  name: 'dark',
  colors: {
    background: {
      base: colorPrimitives.neutral[950],
      elevated: colorPrimitives.neutral[900],
      overlay: colorPrimitives.neutral[800],
      subtle: colorPrimitives.neutral[700],
    },
    text: {
      primary: colorPrimitives.neutral[50],
      secondary: colorPrimitives.neutral[400],
      muted: colorPrimitives.neutral[500],
      inverse: colorPrimitives.neutral[950],
    },
    border: {
      default: colorPrimitives.neutral[700],
      subtle: colorPrimitives.neutral[800],
      strong: colorPrimitives.neutral[600],
    },
    interactive: {
      default: colorPrimitives.primary[500],
      hover: colorPrimitives.primary[400],
      active: colorPrimitives.primary[600],
      muted: colorPrimitives.primary[900],
    },
  },
};
