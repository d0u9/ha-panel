import { createContext, useContext } from "react";

export type ThemeMode = "light" | "dark";

export const ThemeModeContext = createContext<ThemeMode>("light");

/** Observe theme changes without coupling a renderer to the HA data layer. */
export function useThemeMode() {
  return useContext(ThemeModeContext);
}
