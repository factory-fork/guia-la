import {
  Link,
  useGlobalSearchParams,
  usePathname,
  type Href,
} from "expo-router";
import {
  type ComponentRef,
  createContext,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Locale } from "@guia-la/core";
import {
  MIN_HIT_TARGET,
  Text,
  useTheme,
  hoverFeedback,
  onPageRing,
} from "@guia-la/ui";

import { createT, LOCALES } from "@/i18n";
import { serializeQueryParams, switchLocalePath } from "@/lib/locale-path";

const NOOP_SUBSCRIBE = () => () => {};

/** The menu's border, one on each side (its `borderWidth`). */
const MENU_BORDER = 1;
/**
 * Set to `true` around `<Stack>` in `_layout.tsx` when `SiteHeader` is
 * mounted, so screen-level `<LanguageLink>` controls return `null` instead of
 * duplicating `testID="language-link"`. Standalone DOM tests render screens
 * outside `_layout.tsx` and see the default `false`.
 */
export const SharedHeaderContext = createContext(false);

/**
 * The page's language switcher.
 * - `variant="menu"` (default, used in `SiteHeader`): renders a real `<Link href="/">`
 *   anchor before hydration / without JS as progressive enhancement, then upgrades
 *   to an interactive switcher listing all 6 locales with same-page links
 *   (`switchLocalePath`). Web renders a disclosure popover; native renders a
 *   transparent `Modal` overlay so taps outside the header bounds work on
 *   Android and iOS.
 * - `variant="link"`: original `<Link href="/">` fallback kept for standalone
 *   renders outside `_layout.tsx` (avoids calling `usePathname()`).
 */
export function LanguageLink({
  locale,
  variant = "menu",
  headerHeight = null,
}: {
  locale: Locale;
  variant?: "menu" | "link";
  /** The header's height; the menu measures again when it changes. */
  headerHeight?: number | null;
}) {
  const inSharedHeader = useContext(SharedHeaderContext);
  if (inSharedHeader) return null;
  if (variant === "link") {
    return <LanguagePickerLink locale={locale} />;
  }
  return <LanguageMenu locale={locale} headerHeight={headerHeight} />;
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

function LanguageMenu({
  locale,
  headerHeight,
}: {
  locale: Locale;
  headerHeight: number | null;
}) {
  // Progressive enhancement: emit a real `<a href="/">` anchor in static HTML
  // and during initial hydration so no-JS / pre-hydration visitors can always
  // reach the language picker.
  const hydrated = useSyncExternalStore(
    NOOP_SUBSCRIBE,
    () => true,
    () => false,
  );
  if (!hydrated) {
    return <LanguagePickerLink locale={locale} />;
  }
  if (Platform.OS === "web") {
    return <WebLanguageMenu locale={locale} headerHeight={headerHeight} />;
  }
  return <NativeLanguageMenu locale={locale} headerHeight={headerHeight} />;
}

/** What measuring a host node needs; it has it on web and native. */
type MeasuredNode = {
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

/**
 * Where the menu starts, below the header's button, and the most room it has
 * from there. The page around it never scrolls, so the menu must.
 *
 * The button is not always on the header's first row: with large text the
 * navigation wraps, the button sits lower, and a menu placed by the one-row
 * estimate would hang below the window. Each time the menu opens, when the
 * window changes size, and when the header itself lays out again (the offline
 * badge appears, the navigation wraps) at the same window size, the button's
 * bottom edge is measured and used instead. Until it is measured (and in the
 * static export) the estimate is used, so the first render never changes
 * (React hydration).
 *
 * A native `Modal` gets its own window, but it is edge-to-edge: Expo SDK 58
 * makes edge-to-edge mandatory on Android, and React Native 0.88.2 treats
 * `statusBarTranslucent`/`navigationBarTranslucent` as on when it is, so the
 * Dialog shares the app window's origin and the button's measured edge needs
 * no mapping. The Modal's height comes from its content view's `onLayout`
 * (`onFrameLayout`), because Android can lay the Dialog out after the app
 * window changes; the button lives in the app window, so it need not be
 * measured again for that.
 */
function useMenuFrame(
  open: boolean,
  triggerRef: RefObject<unknown>,
  headerHeight: number | null,
) {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const { spacing } = useTheme().tokens;
  // What the first option needs from the outer menu: itself, both borders and
  // the list's padding above it.
  const leastHeight = MIN_HIT_TARGET + 2 * MENU_BORDER + spacing.xs;
  const [buttonBottom, setButtonBottom] = useState<number | null>(null);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    // The header can lay out again while the window keeps its size (the
    // offline badge appears, the navigation wraps): its height is read so
    // this effect measures the button again then. Only the change matters.
    void headerHeight;
    const trigger = triggerRef.current as MeasuredNode | null;
    trigger?.measureInWindow?.((_x, y, _width, measuredHeight) => {
      // No height: the button is not laid out, so there is nothing to use.
      if (measuredHeight > 0) setButtonBottom(y + measuredHeight);
    });
  }, [open, triggerRef, height, width, headerHeight]);
  const onFrameLayout = (event: LayoutChangeEvent) => {
    setFrameHeight(event.nativeEvent.layout.height);
  };
  const gap = spacing.xs;
  const bottomInset = Math.max(insets.bottom, spacing.xs);
  // A zero-height layout means the Modal has not been laid out yet.
  const room = frameHeight !== null && frameHeight > 0 ? frameHeight : height;
  const anchor =
    buttonBottom ??
    Math.max(insets.top, spacing.xs) + MIN_HIT_TARGET + spacing.xs;
  // Keep at least one option on screen: near the window's bottom the menu may
  // give up the gap, never the option.
  const top = Math.min(
    anchor + gap,
    Math.max(0, room - bottomInset - leastHeight),
  );
  return {
    top,
    // Web places the menu with CSS below the trigger, so a top the clamp
    // moved up becomes a smaller (even negative) margin. Off the clamp it is
    // exactly the gap.
    marginTop: top - anchor,
    maxHeight: Math.max(room - top - bottomInset, leastHeight),
    onFrameLayout,
  };
}

function LanguageOptions({
  locale,
  pathname,
  search,
  menuId,
  onSelect,
  style,
}: {
  locale: Locale;
  pathname: string;
  search: string;
  menuId: string;
  onSelect: () => void;
  style: object;
}) {
  const { tokens } = useTheme();
  const t = createT(locale);
  return (
    <View
      nativeID={menuId}
      testID="language-menu"
      {...onPageRing}
      role="group"
      aria-label={t("nav.chooseLanguage")}
      style={[
        {
          minWidth: 168,
          borderRadius: tokens.radius.md,
          borderWidth: MENU_BORDER,
          borderColor: tokens.colors.border,
          backgroundColor: tokens.colors.surface,
        },
        style,
      ]}
    >
      <ScrollView
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ padding: tokens.spacing.xs, gap: 2 }}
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
                {...hoverFeedback("card")}
                aria-current={isCurrent ? "true" : undefined}
                accessibilityState={{ selected: isCurrent }}
                onPress={onSelect}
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
      </ScrollView>
    </View>
  );
}

function WebLanguageMenu({
  locale,
  headerHeight,
}: {
  locale: Locale;
  headerHeight: number | null;
}) {
  const pathname = usePathname();
  const { tokens } = useTheme();
  const t = createT(locale);
  const code = locale.slice(0, 2).toUpperCase();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<ComponentRef<typeof View>>(null);
  const triggerRef = useRef<ComponentRef<typeof View>>(null);
  const { marginTop, maxHeight } = useMenuFrame(open, triggerRef, headerHeight);
  // The focused option goes away with the menu: the keyboard keeps its place.
  const closeToTrigger = () => {
    setOpen(false);
    (triggerRef.current as { focus?: () => void } | null)?.focus?.();
  };

  useEffect(() => {
    if (!open || typeof document === "undefined") {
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
    open && typeof window !== "undefined" ? window.location.search : "";

  return (
    <View ref={containerRef} style={{ position: "relative", zIndex: 30 }}>
      <Pressable
        ref={triggerRef}
        testID="language-link"
        {...hoverFeedback("card")}
        role="button"
        accessibilityRole="button"
        aria-expanded={open}
        aria-controls={menuId}
        accessibilityState={{ expanded: open }}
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
        <LanguageOptions
          locale={locale}
          pathname={pathname}
          search={search}
          menuId={menuId}
          onSelect={closeToTrigger}
          style={{
            position: "absolute",
            top: "100%",
            right: 0,
            marginTop,
            maxHeight,
            zIndex: 30,
          }}
        />
      ) : null}
    </View>
  );
}

function NativeLanguageMenu({
  locale,
  headerHeight,
}: {
  locale: Locale;
  headerHeight: number | null;
}) {
  const pathname = usePathname();
  const params =
    useGlobalSearchParams<Record<string, string | string[] | undefined>>();
  const insets = useSafeAreaInsets();
  const { tokens } = useTheme();
  const t = createT(locale);
  const code = locale.slice(0, 2).toUpperCase();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<ComponentRef<typeof Pressable>>(null);
  const { top, maxHeight, onFrameLayout } = useMenuFrame(
    open,
    triggerRef,
    headerHeight,
  );
  const search = open ? serializeQueryParams(pathname, params) : "";
  const close = () => setOpen(false);

  return (
    <View>
      <Pressable
        ref={triggerRef}
        testID="language-link"
        {...hoverFeedback("card")}
        role="button"
        accessibilityRole="button"
        aria-expanded={open}
        aria-controls={menuId}
        accessibilityState={{ expanded: open }}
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
      <Modal
        transparent
        animationType="fade"
        visible={open}
        onRequestClose={close}
        // Edge-to-edge is mandatory on Android (Expo SDK 58), and these keep
        // the Dialog's window on the app window's origin. React Native turns
        // both on anyway when edge-to-edge is on; saying it here keeps the
        // assumption if that handling changes.
        statusBarTranslucent
        navigationBarTranslucent
      >
        {/* VoiceOver's escape gesture: iOS has no back button, and the
            backdrop is hidden from it. */}
        <View
          style={{ flex: 1 }}
          onAccessibilityEscape={close}
          onLayout={onFrameLayout}
        >
          <Pressable
            testID="language-menu-backdrop"
            accessible={false}
            importantForAccessibility="no"
            onPress={close}
            style={StyleSheet.absoluteFill}
          />
          <LanguageOptions
            locale={locale}
            pathname={pathname}
            search={search}
            menuId={menuId}
            onSelect={close}
            style={{
              position: "absolute",
              top,
              maxHeight,
              right: Math.max(insets.right, tokens.spacing.lg),
            }}
          />
        </View>
      </Modal>
    </View>
  );
}
