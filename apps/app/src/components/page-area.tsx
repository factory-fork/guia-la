import { usePathname } from "expo-router";
import type { ReactNode } from "react";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { barLocale } from "@/lib/bottom-bar";

/**
 * The room a page has above the bottom bar. The bar sits over the phone's
 * home indicator, so the page must not leave that room a second time.
 */
export function PageArea({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const bar = barLocale(usePathname()) !== null;
  return (
    <SafeAreaInsetsContext.Provider
      value={bar ? { ...insets, bottom: 0 } : insets}
    >
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}
