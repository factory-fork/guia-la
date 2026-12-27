import { Link } from "expo-router";
import { Pressable } from "react-native";

import type { Locale } from "@guia-la/core";
import { MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

import { createT } from "@/i18n";

/** The page's language, and the way to the page that changes it. */
export function LanguageLink({ locale }: { locale: Locale }) {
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
