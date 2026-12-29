import { useLocalSearchParams } from "expo-router";
import type { Metadata } from "expo-router/server";
import { useTranslation } from "react-i18next";

import { Heading } from "@guia-la/ui";

import { Screen } from "@/components/screen";
import { isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";

/**
 * Weather (issue #228): /<locale>/weather. Stub while the failing tests are
 * written; the page itself lands in the next change.
 */
type Params = Record<string, string | string[]>;

export function generateStaticParams(): Params[] {
  return LOCALES.map((locale) => ({ locale }));
}

export function generateMetadata(_request: unknown, _params: Params): Metadata {
  return {};
}

export default function Weather() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  if (!isLocale(locale)) return null;
  return (
    <LocaleProvider locale={locale}>
      <Screen>
        <WeatherContent />
      </Screen>
    </LocaleProvider>
  );
}

function WeatherContent() {
  const { t } = useTranslation();
  return <Heading level={1}>{t("weather.title")}</Heading>;
}
