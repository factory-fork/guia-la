import { useRouter } from "expo-router";
import type { ComponentType, ReactNode } from "react";
import { ScrollView, View } from "react-native";

import type { ApiResult } from "@guia-la/api-client";
import type { Locale } from "@guia-la/core";
import type { TideData } from "@guia-la/contracts";
import { Column, Columns, inset, PageColumn, useTheme } from "@guia-la/ui";

import { PageHero } from "@/components/page-hero";
import { Screen } from "@/components/screen";
import { countedTime, hasApi, readTides } from "@/data/api";
import { getJourneyDataset } from "@/data/destination";
import { PAGE_DRAWINGS } from "@/data/destination-art";
import { useServerClock } from "@/hooks/use-server-clock";
import { LocaleProvider } from "@/i18n/provider";

/** A translate function: the route's createT(locale), or a test stand-in. */
type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

/** The weather page: its address, and how a phone app opens it. */
interface WeatherLink {
  href: string;
  onOpen: () => void;
}

interface SectionProps {
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
}

/**
 * The tides widget as this host uses it. As in transport.tsx, the host names
 * the shape it needs instead of importing the widget's own types: only
 * generated files may import a widget package, so the route hands the widget
 * over as a value, and the type-check of that route proves the two fit.
 */
export interface TidesWidget {
  TidesScreen: ComponentType<{
    t: Translate;
    /** Set only when the host has no loader to give: the screen shows that state. */
    state?: "error";
    /**
     * Reads the destination's tide answer, whole. The screen runs the loader
     * itself and bounds it with its own deadline and retry.
     */
    load?: () => Promise<ApiResult<TideData>>;
    /** Number and date formatting locale; the strings come from `t`. */
    locale?: string;
    /** The API's time, kept current here; null while it is unknown. */
    now?: number | null;
    /** The top of the page, with its one h1. */
    header?: ReactNode;
    /** Linked from the card under the tides. */
    weather?: WeatherLink;
  }>;
  /** A link to the weather page. It takes no forecast. */
  WeatherCard: ComponentType<{ t: Translate; weather: WeatherLink }>;
}

export interface TidesHostProps extends SectionProps {
  locale: Locale;
  widget: TidesWidget;
}

/**
 * The tides host (spec mvp-cotijuba 7): the screen behind the tides widget's
 * route. Unlike the other hosts it hands the read over: the widget's screen
 * runs the loader itself, with its own deadline and retry, because it needs
 * the whole answer (the envelope ends the curve's validity). It reads from
 * effects only: a static export renders the loading state and makes no
 * request (spec mvp-cotijuba 6).
 */
export default function TidesHost({ locale, t, widget }: TidesHostProps) {
  return (
    // Like every screen, the page runs under the route's locale provider:
    // it keeps the document's language in step on web.
    <LocaleProvider locale={locale}>
      <Screen testID="tides-host">
        <HostBody locale={locale} t={t} widget={widget} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: TidesHostProps) {
  const { tokens } = useTheme();
  const router = useRouter();
  const weatherHref = `/${locale}/weather` as const;
  const weather = {
    href: weatherHref,
    onOpen: () => router.push(weatherHref),
  };
  const dataset = getJourneyDataset();
  const destination = dataset.ok ? dataset.value.destination : null;
  // The saved tides are chosen by the time that an earlier screen learned, so
  // this screen goes by it too until the API answers.
  const { now, reads } = useServerClock(
    destination?.timeZone ?? "UTC",
    countedTime,
  );
  const header = (
    <PageHero
      title={t("widgets.tides.title")}
      drawing={destination ? PAGE_DRAWINGS[destination.id]?.tides : undefined}
      locale={locale}
      back={{ href: `/${locale}`, label: t("common.back") }}
    />
  );
  return (
    <ScrollView>
      <PageColumn>
        {hasApi() ? (
          // The loader is this module's reader, so its identity never changes
          // and a re-render never restarts the read. A new day does: the
          // screen starts over when the destination's date changes. The panel
          // shows the weather card itself.
          <widget.TidesScreen
            key={reads}
            t={t}
            load={readTides}
            locale={locale}
            now={now}
            header={header}
            weather={weather}
          />
        ) : (
          // Without a loader the screen shows the state it is given. A build
          // with no API has nothing that trying again could change (spec
          // mvp-cotijuba 3), so it gets no loader and its error has no retry.
          <Columns from="wide" {...inset}>
            <Column>{header}</Column>
            <Column>
              <View
                style={{ gap: tokens.spacing.md, padding: tokens.spacing.lg }}
              >
                <widget.TidesScreen t={t} state="error" header={header} />
                <widget.WeatherCard t={t} weather={weather} />
              </View>
            </Column>
          </Columns>
        )}
      </PageColumn>
    </ScrollView>
  );
}
