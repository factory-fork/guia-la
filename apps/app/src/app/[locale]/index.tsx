import { Link, useLocalSearchParams, type Href } from "expo-router";
import type { Metadata } from "expo-router/server";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import {
  resolveContent,
  type DestinationData,
  type Locale,
  type Place,
} from "@guia-la/core";
import { Heading, MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

import { DrawnMap } from "@/components/drawn-map";
import {
  EmptyView,
  ErrorView,
  LoadingView,
  MachineTranslatedBadge,
  OfflineHint,
  ShowingOriginalBadge,
} from "@/components/journey-ui";
import { NextBoats } from "@/components/next-boats";
import { NotFoundView } from "@/components/not-found-view";
import { Picture } from "@/components/picture";
import { coverUri } from "@/components/place-photos";
import { RiverStrip } from "@/components/river-strip";
import { Screen } from "@/components/screen";
import { SiteLinks } from "@/components/site-links";
import { hasApi, readNextBoats, readTides } from "@/data/api";
import { getJourneyDataset } from "@/data/destination";
import { DRAWN_MAPS, KIND_DRAWINGS } from "@/data/destination-art";
import { useApiRead } from "@/hooks/use-api-read";
import { useDestination } from "@/hooks/use-destination";
import { createT, isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { linkTargetStyle } from "@/lib/link-target-style";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";
import { dayIn, ranOut, riverStrip } from "@/lib/river-day";
import { useVisibleWidgets } from "@/lib/visible-widgets";

/**
 * Home (issue #219): /<locale>. What a visitor on the pier needs first: the
 * next boat, the rest of the day on the river, and where to go. The island's
 * drawing and the places are in the exported page; the times are read from
 * the API when it opens.
 */

type Params = Record<string, string | string[]>;

/** The drawings are made for a phone; a computer gets the same column. */
const COLUMN = 480;
const CARD = { width: 232, height: 172 };
const CARDS = 6;
/** The API's most: enough for the rest of a day both ways. */
const DEPARTURES = 20;
/** Long enough that a phone whose clock is wrong doesn't ask all the time. */
const ASK_AGAIN_MS = 120_000;

export function generateStaticParams(): Params[] {
  return LOCALES.map((locale) => ({ locale }));
}

export function generateMetadata(_request: unknown, params: Params): Metadata {
  const locale = String(params.locale);
  if (!isLocale(locale)) return {};
  const dataset = getJourneyDataset();
  if (!dataset.ok) return {};
  const names = { destination: dataset.value.destination.name };
  const t = createT(locale);
  const title = t("home.title", names);
  const description = t("home.description", names);
  return {
    title,
    description,
    alternates: { languages: languageAlternates((l) => `/${l}`, "/") },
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

export default function Home() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  if (!isLocale(locale)) return <NotFoundView />;
  return (
    <LocaleProvider locale={locale}>
      <HomeContent />
    </LocaleProvider>
  );
}

function HomeContent() {
  const { state, retry } = useDestination();
  return (
    <Screen>
      <OfflineHint visible={state.offline} />
      {state.status === "loading" && <LoadingView />}
      {state.status === "empty" && <EmptyView />}
      {state.status === "error" && state.error && (
        <ErrorView error={state.error} retry={retry} />
      )}
      {state.status === "loaded" && state.data && <Guide data={state.data} />}
    </Screen>
  );
}

function Guide({ data: { destination, places } }: { data: DestinationData }) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language as Locale;
  const widgets = useVisibleWidgets(destination.id);
  const map = DRAWN_MAPS[destination.id];
  const { spacing } = tokens;
  const credit = map && t("home.mapCredit", { credit: map.credit });
  return (
    <ScrollView testID="home">
      <View style={{ width: "100%", maxWidth: COLUMN, alignSelf: "center" }}>
        {map ? (
          <DrawnMap
            map={map}
            name={destination.name}
            places={places}
            defaultLocale={destination.defaultLocale}
          />
        ) : null}
        <View
          style={{
            ...(map && { position: "absolute", top: 0, left: 0, right: 0 }),
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            padding: spacing.lg,
          }}
        >
          <Heading level={1} style={map && { color: tokens.colors.bar }}>
            {destination.name}
          </Heading>
          <LanguageLink locale={locale} />
        </View>
        {"transport" in widgets ? (
          <River
            name={destination.name}
            timeZone={destination.timeZone}
            tides={"tides" in widgets}
          />
        ) : null}
        <Starters places={places} defaultLocale={destination.defaultLocale} />
        <View style={{ gap: spacing.sm, padding: spacing.lg }}>
          {"places" in widgets ? (
            <TextLink
              href={`/${locale}/widgets/places`}
              label={t("home.openMap")}
            />
          ) : null}
          {credit ? (
            <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
              {credit}
            </Text>
          ) : null}
          <SiteLinks locale={locale} />
        </View>
      </View>
    </ScrollView>
  );
}

function LanguageLink({ locale }: { locale: Locale }) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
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

/** The time, kept current: a phone may lie on this page for an hour. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The dark band: the next boats, and the strip of the hours ahead. */
function River({
  name,
  timeZone,
  tides,
}: {
  name: string;
  timeZone: string;
  tides: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language;
  const now = useNow();
  const api = hasApi();
  // The answers say "today": a page left open past midnight asks again.
  const day = dayIn(timeZone, now);
  const { state: boats, retry } = useApiRead(
    `boats ${day}`,
    api ? () => readNextBoats(DEPARTURES) : null,
  );
  // A timetable that is being corrected answers with no boats for a while.
  const done =
    boats.status === "loaded" &&
    (!boats.data.data_available || ranOut(boats.data.departures, now));
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(retry, ASK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [done, retry]);
  // The tide is an extra here: without it the strip shows the boats alone,
  // and the tides page has its own error and retry.
  const { state: tide } = useApiRead(
    `tides ${day}`,
    api && tides ? readTides : null,
  );
  const tideData =
    tide.status === "loaded" && tide.data.ok && tide.data.data.data_available
      ? tide.data.data
      : null;
  const strip =
    boats.status === "loaded"
      ? riverStrip({
          now,
          timeZone: boats.data.timezone,
          from: name,
          departures: boats.data.departures,
          points: tideData?.points ?? [],
        })
      : null;
  const { bar, onBar } = tokens.colors;
  const { spacing } = tokens;
  return (
    <View
      testID="river"
      style={{
        gap: spacing.lg,
        minHeight: 220,
        padding: spacing.lg,
        paddingTop: spacing.sm,
        backgroundColor: bar,
        borderBottomLeftRadius: tokens.radius.xl,
        borderBottomRightRadius: tokens.radius.xl,
      }}
    >
      {boats.status === "loading" ? (
        <Text variant="body" style={{ color: onBar }}>
          {t("home.boatsLoading")}
        </Text>
      ) : null}
      {boats.status === "error" ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="body" style={{ color: onBar }}>
            {t("home.boatsError")}
          </Text>
          {boats.error.kind === "unavailable" ? null : (
            <Pressable
              accessibilityRole="button"
              onPress={retry}
              style={linkTargetStyle(tokens)}
            >
              <Text
                variant="label"
                style={{ color: onBar, textDecorationLine: "underline" }}
              >
                {t("common.retry")}
              </Text>
            </Pressable>
          )}
        </View>
      ) : null}
      {boats.status === "loaded" ? (
        <NextBoats departures={boats.data.departures} now={now} from={name} />
      ) : null}
      {strip ? <RiverStrip strip={strip} /> : null}
      {strip && strip.tides.length > 0 && tideData?.table ? (
        <Text variant="caption" style={{ color: onBar }}>
          {t("home.tideNote", { station: tideData.table.station })}
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: spacing.xl,
        }}
      >
        <TextLink
          href={`/${locale}/widgets/transport`}
          label={t("home.seeBoats")}
          color={onBar}
        />
        {tides ? (
          <TextLink
            href={`/${locale}/widgets/tides`}
            label={t("home.seeTides")}
            color={onBar}
          />
        ) : null}
      </View>
    </View>
  );
}

function TextLink({
  href,
  label,
  color,
}: {
  href: string;
  label: string;
  color?: string;
}) {
  const { tokens } = useTheme();
  return (
    <Link href={href as Href} asChild>
      <Pressable style={linkTargetStyle(tokens)}>
        <Text
          variant="label"
          style={{
            color: color ?? tokens.colors.primary,
            textDecorationLine: "underline",
          }}
        >
          {label}
        </Text>
      </Pressable>
    </Link>
  );
}

/** A first few places, the ones with a photo ahead of the others. */
function Starters({
  places,
  defaultLocale,
}: {
  places: readonly Place[];
  defaultLocale: Locale;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language as Locale;
  const { spacing } = tokens;
  const shown = [...places]
    .sort((a, b) => Number(!coverUri(a)) - Number(!coverUri(b)))
    .slice(0, CARDS);
  return (
    <View style={{ gap: spacing.md, paddingTop: spacing.xl }}>
      <Heading level={2} style={{ paddingHorizontal: spacing.lg }}>
        {t("home.start")}
      </Heading>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          gap: spacing.md,
          paddingHorizontal: spacing.lg,
        }}
      >
        {shown.map((place) => {
          const content = resolveContent(place, locale, defaultLocale);
          return (
            <Link
              key={place.id}
              href={`/${locale}/places/${place.slug}` as Href}
              asChild
            >
              <Pressable
                testID={`starter-${place.slug}`}
                style={{ width: CARD.width, gap: spacing.xs }}
              >
                <Picture
                  source={coverUri(place) ?? KIND_DRAWINGS[place.category]}

                  alt=""
                  style={{ ...CARD, borderRadius: tokens.radius.xl }}
                />
                <Text
                  variant="heading"
                  numberOfLines={2}
                  style={{ marginTop: spacing.xs }}
                >
                  {content.name}
                </Text>
                <Text
                  variant="bodySmall"
                  numberOfLines={2}
                  style={{ color: tokens.colors.textMuted }}
                >
                  {content.summary}
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: spacing.xs,
                  }}
                >
                  {content.isFallback ? (
                    <ShowingOriginalBadge locale={content.locale} />
                  ) : null}
                  {content.machineTranslated ? (
                    <MachineTranslatedBadge />
                  ) : null}
                </View>
              </Pressable>
            </Link>
          );
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: spacing.lg }}>
        <TextLink href={`/${locale}/places`} label={t("home.allPlaces")} />
      </View>
    </View>
  );
}
