export type ThemeName = 'dark' | 'light';

export interface ThemeColors {
  background: {
    base: string;
    elevated: string;
    overlay: string;
    subtle: string;
  };
  text: {
    primary: string;
    secondary: string;
    muted: string;
    inverse: string;
  };
  border: {
    default: string;
    subtle: string;
    strong: string;
  };
  interactive: {
    default: string;
    hover: string;
    active: string;
    muted: string;
  };
}

export interface Theme {
  name: ThemeName;
  colors: ThemeColors;
}

export interface ThemeConfig {
  defaultTheme: ThemeName;
  themes: Record<ThemeName, Theme>;
}
