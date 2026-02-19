export { darkTheme } from "./dark";
export { lightTheme } from "./light";
export type { Theme, ThemeName, ThemeConfig, ThemeColors } from "./types";

import { darkTheme } from "./dark";
import { lightTheme } from "./light";
import type { ThemeConfig, ThemeName } from "./types";

export const themeConfig: ThemeConfig = {
  defaultTheme: "dark",
  themes: {
    dark: darkTheme,
    light: lightTheme,
  },
};

/**
 * Set the theme on the document root element.
 * This updates the CSS custom properties to match the selected theme.
 */
export function setTheme(theme: ThemeName): void {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
  }
}

/**
 * Get the current theme from the document root element.
 */
export function getTheme(): ThemeName {
  if (typeof document !== "undefined") {
    const theme = document.documentElement.getAttribute("data-theme");
    if (theme === "light" || theme === "dark") {
      return theme;
    }
  }
  return "dark";
}

/**
 * Toggle between light and dark themes.
 */
export function toggleTheme(): ThemeName {
  const current = getTheme();
  const next = current === "dark" ? "light" : "dark";
  setTheme(next);
  return next;
}
