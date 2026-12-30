import { Link, usePathname, type Href } from "expo-router";
import {
  type ComponentRef,
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Platform, Pressable, View } from "react-native";

import type { Locale } from "@guia-la/core";
import { MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

import { createT, LOCALES } from "@/i18n";
import { switchLocalePath } from "@/lib/locale-path";

/**
 * Set to `true` around `<Stack>` in `_layout.tsx` when `SiteHeader` is
 * mounted, so screen-level `<LanguageLink>` controls return `null` instead of
 * duplicating `testID="language-link"`. Standalone DOM tests render screens
 * outside `_layout.tsx` and see the default `false`.
 */
export const SharedHeaderContext = createContext(false);

/**
 * The page's language switcher.
 * - `variant="menu"` (default, used in `SiteHeader`): toggles an accessible
 *   popover listing all 6 locales with same-page links (`switchLocalePath`).
 * - `variant="link"`: original `<Link href="/">` fallback kept for standalone
 *   renders outside `_layout.tsx` (avoids calling `usePathname()`).
 */
export function LanguageLink({
  locale,
  variant = "menu",
}: {
  locale: Locale;
  variant?: "menu" | "link";
}) {
  const inSharedHeader = useContext(SharedHeaderContext);
  if (inSharedHeader) return null;
  if (variant === "link") {
    return <LanguagePickerLink locale={locale} />;
  }
  return <LanguageMenu locale={locale} />;
}

function LanguagePickerLink({ locale }: { locale: Locale }) {
  const { tokens } = useTheme();
  const t = createT(locale);
  const code = locale.slice(0, 2).toUpperCase();
  return (
    <Link href="/" asChild>
      <Pressable
        testID="language-link"
        // The name a screen reader says holds the text a visitor sees.
        accessibilityLabel={`${code}, ${t("home.language", {
          language: t(`locales.${locale}`),
        })}`}
        style={{
          minWidth: 52,
          minHeight: MIN_HIT_TARGET,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: tokens.spacing.md,
          borderRadius: tokens.radius.full,
          backgroundColor: tokens.colors.onBar,
        }}
      >
        <Text variant="label" style={{ color: tokens.colors.bar }}>
          {code}
        </Text>
      </Pressable>
    </Link>
  );
}

function LanguageMenu({ locale }: { locale: Locale }) {
  const pathname = usePathname();
  const { tokens } = useTheme();
  const t = createT(locale);
  const code = locale.slice(0, 2).toUpperCase();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<ComponentRef<typeof View>>(null);
  const triggerRef = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (!open || Platform.OS !== "web" || typeof document === "undefined") {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        (triggerRef.current as { focus?: () => void } | null)?.focus?.();
      }
    };
    const onMouseDown = (event: MouseEvent) => {
      const container = containerRef.current as unknown as Node | null;
      if (
        container &&
        typeof container.contains === "function" &&
        event.target instanceof Node &&
        !container.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  const search =
    open && Platform.OS === "web" && typeof window !== "undefined"
      ? window.location.search
      : "";

  return (
    <View ref={containerRef} style={{ position: "relative", zIndex: 30 }}>
      <Pressable
        ref={triggerRef}
        testID="language-link"
        role="button"
        accessibilityRole="button"
        aria-expanded={open}
        aria-controls={menuId}
        accessibilityState={{ expanded: open }}
        // The name a screen reader says holds the text a visitor sees.
        accessibilityLabel={`${code}, ${t("home.language", {
          language: t(`locales.${locale}`),
        })}`}
        onPress={() => setOpen((current) => !current)}
        style={{
          minWidth: 52,
          minHeight: MIN_HIT_TARGET,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: tokens.spacing.md,
          borderRadius: tokens.radius.full,
          backgroundColor: tokens.colors.onBar,
        }}
      >
        <Text variant="label" style={{ color: tokens.colors.bar }}>
          {code}
        </Text>
      </Pressable>
      {open ? (
        <View
          nativeID={menuId}
          testID="language-menu"
          role="group"
          aria-label={t("nav.chooseLanguage")}
          style={{
            position: "absolute",
            top: "100%",
            right: 0,
            marginTop: tokens.spacing.xs,
            minWidth: 168,
            padding: tokens.spacing.xs,
            gap: 2,
            borderRadius: tokens.radius.md,
            borderWidth: 1,
            borderColor: tokens.colors.border,
            backgroundColor: tokens.colors.surface,
            zIndex: 30,
          }}
        >
          {LOCALES.map((target) => {
            const isCurrent = target === locale;
            const color = isCurrent
              ? tokens.colors.onHighlight
              : tokens.colors.text;
            return (
              <Link
                key={target}
                href={switchLocalePath(pathname, search, target) as Href}
                asChild
              >
                <Pressable
                  role="link"
                  testID={`language-option-${target}`}
                  aria-current={isCurrent ? "true" : undefined}
                  accessibilityState={{ selected: isCurrent }}
                  onPress={() => setOpen(false)}
                  style={{
                    minHeight: MIN_HIT_TARGET,
                    justifyContent: "center",
                    paddingHorizontal: tokens.spacing.md,
                    borderRadius: tokens.radius.sm,
                    backgroundColor: isCurrent
                      ? tokens.colors.highlight
                      : "transparent",
                  }}
                >
                  <Text variant="label" numberOfLines={1} style={{ color }}>
                    {t(`locales.${target}`)}
                  </Text>
                </Pressable>
              </Link>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
