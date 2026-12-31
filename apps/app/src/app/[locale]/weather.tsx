import { useLocalSearchParams } from "expo-router";
import type { Metadata } from "expo-router/server";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import type { Locale } from "@guia-la/core";
import { Column, Columns, inset, PageColumn, useTheme } from "@guia-la/ui";

import { NotFoundView } from "@/components/not-found-view";
import { Screen } from "@/components/screen";
import { WeatherDays } from "@/components/weather-days";
import { WeatherHours } from "@/components/weather-hours";
import {
  WeatherMissing,
  WeatherNow,
  WeatherRain,
  WeatherSky,
  WeatherWaiting,
} from "@/components/weather-sky";
import { WeatherSource } from "@/components/weather-source";
import { WeatherSun } from "@/components/weather-sun";
import { WeatherTiles } from "@/components/weather-tiles";
import { getJourneyDataset } from "@/data/destination";
import { useServerClock } from "@/hooks/use-server-clock";
import { useWeather } from "@/hooks/use-weather";
import { createT, isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";
import { nextRain, pictureOf } from "@/lib/weather";
import { daysAhead, today } from "@/lib/weather-view";

/**
 * Weather (issue #228): /<locale>/weather. The forecast is read from the API
 * when the page opens, so the exported page holds the loading state. Every
 * time on it is the island's, by the server's clock.
 */

type Params = Record<string, string | string[]>;

export function generateStaticParams(): Params[] {
  return LOCALES.map((locale) => ({ locale }));
}

export function generateMetadata(_request: unknown, params: Params): Metadata {
  const locale = String(params.locale);
  const dataset = getJourneyDataset();
  if (!isLocale(locale) || !dataset.ok) return {};
  const { destination } = dataset.value;
  const t = createT(locale);
  const title = t("meta.placeTitle", {
    name: t("weather.title"),
    destination: destination.name,
  });
  const description = t("weather.description", {
    destination: destination.name,
  });
  return {
    title,
    description,
    alternates: {
      languages: languageAlternates(
        (l) => `/${l}/weather`,
        `/${destination.defaultLocale}/weather`,
      ),
    },
    openGraph: {
      title,
      description,
      locale: ogLocale(locale),
      alternateLocale: ogAlternateLocales(locale),
      type: "website",
      images: [destinationOgImage],
    },
  };
}

export default function Weather() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  if (!isLocale(locale)) return <NotFoundView />;
  return (
    <LocaleProvider locale={locale}>
      <WeatherContent />
    </LocaleProvider>
  );
}

function WeatherContent() {
  const { i18n } = useTranslation();
  const { tokens } = useTheme();
  const { spacing } = tokens;
  const locale = i18n.language as Locale;
  const t = createT(locale);
  const dataset = getJourneyDataset();
  // This zone only says when a new day asks for a new read. What the page
  // writes is in the forecast's own zone.
  const weather = useWeather(
    useServerClock(dataset.ok ? dataset.value.destination.timeZone : "UTC"),
  );
  const ready = weather.status === "ready" ? weather : null;
  const timeZone = ready?.data.timezone ?? "UTC";
  const day = ready ? today(ready.data.days, ready.now, timeZone) : null;
  const rain = ready ? nextRain(ready.data.hours, ready.now) : null;
  return (
    <Screen>
      <ScrollView testID="weather">
        <PageColumn>
          {/* One column on a phone. On a computer the sky and now stand left
              of the rest. Without a forecast the sky stands alone, in the
              middle. */}
          <Columns from="wide" {...inset}>
            <Column sticky>
              <WeatherSky
                locale={locale}
                title={t("weather.title")}
                back={t("common.back")}
                picture={ready && pictureOf(ready.hour.code, ready.hour.is_day)}
                rain={
                  ready && rain ? (
                    <WeatherRain
                      rain={rain}
                      now={ready.now}
                      timeZone={timeZone}
                      t={t}
                    />
                  ) : null
                }
              >
                {ready ? (
                  <WeatherNow hour={ready.hour} day={day} t={t} />
                ) : null}
                {weather.status === "loading" ? (
                  <WeatherWaiting label={t("weather.loading")} />
                ) : null}
                {weather.status === "unavailable" ? (
                  <WeatherMissing
                    message={t("weather.unavailable")}
                    retryLabel={t("weather.retry")}
                    onRetry={weather.retry}
                  />
                ) : null}
              </WeatherSky>
            </Column>
            {ready || weather.status === "loading" ? (
              // It holds its place while the forecast loads, so the sky does
              // not change width.
              <Column>
                {ready ? (
                  // Its own background: the exported page is light, and keeps
                  // that under what is added later on a phone set to dark.
                  <View
                    style={{
                      gap: spacing.xl,
                      padding: spacing.lg,
                      backgroundColor: tokens.colors.background,
                    }}
                  >
                    <WeatherHours
                      hour={ready.hour}
                      hours={ready.data.hours}
                      now={ready.now}
                      timeZone={timeZone}
                      locale={locale}
                      t={t}
                    />
                    <WeatherTiles hour={ready.hour} locale={locale} t={t} />
                    {day ? (
                      <WeatherSun
                        day={day}
                        now={ready.now}
                        timeZone={timeZone}
                        locale={locale}
                        t={t}
                      />
                    ) : null}
                    <WeatherDays
                      days={daysAhead(ready.data.days, ready.now, timeZone)}
                      locale={locale}
                      t={t}
                    />
                    <WeatherSource weather={ready.data} />
                  </View>
                ) : null}
              </Column>
            ) : null}
          </Columns>
        </PageColumn>
      </ScrollView>
    </Screen>
  );
}
