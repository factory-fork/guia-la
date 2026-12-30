import { usePathname } from "expo-router";
import { useContext, type ReactNode } from "react";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { SharedHeaderContext } from "@/components/language-link";
import { useIsWideScreen } from "@/hooks/use-wide-screen";
import { barLocale } from "@/lib/bottom-bar";

/**
 * Safe-area insets passed to the active screen.
 * - On localized routes inside `_layout.tsx` (`SharedHeaderContext === true`),
 *   `SiteHeader` owns the top inset so `Screen` receives `top: 0`.
 * - On localized narrow viewports (`< 768px`), `BottomBar` owns the bottom
 *   inset so `Screen` receives `bottom: 0`; on wide viewports (`>= 768px`),
 *   `BottomBar` is hidden and `Screen` keeps the native bottom inset.
 * - On routes without the header/bar (`/`, `/storybook`, `/+not-found`), both
 *   insets pass through unchanged.
 */
export function PageArea({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const hasSharedHeader = useContext(SharedHeaderContext);
  const localized = barLocale(usePathname()) !== null;
  const isWide = useIsWideScreen();
  const hasHeader = hasSharedHeader && localized;
  const hasBottomBar = localized && !isWide;
  return (
    <SafeAreaInsetsContext.Provider
      value={{
        ...insets,
        top: hasHeader ? 0 : insets.top,
        bottom: hasBottomBar ? 0 : insets.bottom,
      }}
    >
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}
