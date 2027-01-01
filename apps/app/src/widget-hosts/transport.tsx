import { useId, useState, type ComponentType, type ReactNode } from "react";
import { ScrollView, View } from "react-native";

import type { Locale } from "@guia-la/core";
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
} from "@guia-la/contracts";
import {
  Column,
  Columns,
  inset,
  PageColumn,
  TabPanel,
  useTheme,
} from "@guia-la/ui";

import { ErrorView, LoadingView } from "@/components/journey-ui";
import { PageHero } from "@/components/page-hero";
import { Screen } from "@/components/screen";
import {
  hasApi,
  readBoatRoute,
  readBoatSchedules,
  readNextBoats,
} from "@/data/api";
import { getJourneyDataset } from "@/data/destination";
import { PAGE_DRAWINGS } from "@/data/destination-art";
import { useApiRead, type ApiReadState } from "@/hooks/use-api-read";
import { useBoatRead } from "@/hooks/use-boat-read";
import { useMoreBoats } from "@/hooks/use-more-boats";
import { useServerClock } from "@/hooks/use-server-clock";
import { LocaleProvider } from "@/i18n/provider";
import { leaves, ranOut } from "@/lib/river-day";

/** A translate function: the route's createT(locale), or a test stand-in. */
type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

interface SectionProps {
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
}

/**
 * The transport widget as this host uses it. The host names the shape it
 * needs instead of importing the widget's own types: only generated files
 * may import a widget package, so the route hands the widget over as a
 * value, and the type-check of that route proves the two fit.
 */
export interface TransportWidget {
  NextDepartureCard: ComponentType<
    SectionProps & {
      data: BoatData | BoatProvenanceData;
      now: number | null;
      /** The place whose own departures come first. */
      from?: string;
    }
  >;
  RoutePicker: ComponentType<
    SectionProps & {
      data: BoatScheduleListData;
      /** The open route: the server's route_id. */
      selected: string | null;
      onSelect: (routeId: string) => void;
      /** The id of the part of the page that shows the open route. */
      panel: string;
    }
  >;
  RouteDetail: ComponentType<
    SectionProps & { data: BoatRouteData; now: number | null }
  >;
}

export interface TransportHostProps extends SectionProps {
  locale: Locale;
  widget: TransportWidget;
}

/** The API's most: enough for the next boat each way. */
const DEPARTURES = 20;

/**
 * The transport host (spec mvp-cotijuba 5, redrawn for issue #226): the
 * screen behind the transport widget's route. It reads the API for the
 * widget, one bounded read per section (hooks/use-api-read.ts), so a failure
 * in one hides nothing in the others, and one message stands for both when
 * neither the next boats nor the timetables load. It reads from effects only: a static
 * export renders the loading state and makes no request (spec 6).
 */
export default function TransportHost({
  locale,
  t,
  widget,
}: TransportHostProps) {
  return (
    // The shared state views read the translator through react-i18next, like
    // every screen, so the host carries the route's locale provider.
    <LocaleProvider locale={locale}>
      <Screen testID="transport-host">
        <HostBody locale={locale} t={t} widget={widget} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: TransportHostProps) {
  const { tokens } = useTheme();
  const api = hasApi();
  const dataset = getJourneyDataset();
  const destination = dataset.ok ? dataset.value.destination : null;
  // `now` is null until the API has said what time it is: the times show
  // without it, and nothing is counted (SPEC.md 9).
  const { now, reads } = useServerClock(destination?.timeZone ?? "UTC");
  // The route the visitor picked (the server's route_id).
  const [picked, setPicked] = useState<string | null>(null);
  const next = useBoatRead(
    `${locale} ${reads}`,
    api ? () => readNextBoats(DEPARTURES) : null,
  );
  useMoreBoats(
    next.state.status === "loaded" &&
      (!next.state.data.data_available ||
        (now !== null && ranOut(next.state.data.departures, now))),
    next.refresh,
  );
  const list = useApiRead(`${locale} ${reads}`, api ? readBoatSchedules : null);
  const failed =
    next.state.status === "error" && list.state.status === "error"
      ? list.state
      : null;
  return (
    <ScrollView>
      <PageColumn>
        {/* One column on a phone. On a computer the title and the next boats
            stand left of the timetables; the order stays the phone's. */}
        <Columns from="wide" {...inset}>
          <Column>
            <PageHero
              title={t("widgets.transport.title")}
              drawing={
                destination ? PAGE_DRAWINGS[destination.id]?.boats : undefined
              }
              locale={locale}
            />
            {failed ? null : (
              <ReadView read={next} t={t}>
                {(data) => (
                  <widget.NextDepartureCard
                    data={data}
                    t={t}
                    locale={locale}
                    now={now}
                    from={destination?.name}
                  />
                )}
              </ReadView>
            )}
          </Column>
          <Column>
            {failed ? (
              <ReadView
                read={{
                  state: failed,
                  retry: () => {
                    next.retry();
                    list.retry();
                  },
                }}
                t={t}
              >
                {() => null}
              </ReadView>
            ) : (
              <View
                style={{ gap: tokens.spacing.lg, padding: tokens.spacing.lg }}
              >
                <Timetables
                  list={list}
                  input={`${locale} ${reads}`}
                  now={now}
                  from={destination?.name ?? ""}
                  picked={picked}
                  onPick={setPicked}
                  locale={locale}
                  t={t}
                  widget={widget}
                />
              </View>
            )}
          </Column>
        </Columns>
      </PageColumn>
    </ScrollView>
  );
}

/** The routes to pick from, and the day and week of the open one. */
function Timetables({
  list,
  input,
  now,
  from,
  picked,
  onPick,
  locale,
  t,
  widget,
}: TransportHostProps & {
  list: { state: ApiReadState<BoatScheduleListData>; retry: () => void };
  input: string;
  now: number | null;
  /** The destination's name: its own departures open first. */
  from: string;
  picked: string | null;
  onPick: (routeId: string) => void;
}) {
  const panel = useId();
  const routes =
    list.state.status === "loaded" && list.state.data.data_available
      ? list.state.data.routes
      : [];
  const open =
    routes.find((route) => route.route_id === picked) ??
    routes.find((route) => leaves(route, from)) ??
    routes[0];
  return (
    <ReadView read={list} t={t}>
      {(data) => (
        <>
          <widget.RoutePicker
            data={data}
            t={t}
            locale={locale}
            selected={open?.route_id ?? null}
            onSelect={onPick}
            panel={panel}
          />
          {open ? (
            <TabPanel id={panel} selected={open.route_id}>
              <Route
                // Each route is its own read, and opens on today.
                key={open.route_id}
                input={input}
                routeId={open.route_id}
                now={now}
                locale={locale}
                t={t}
                widget={widget}
              />
            </TabPanel>
          ) : null}
        </>
      )}
    </ReadView>
  );
}

function Route({
  input,
  routeId,
  now,
  locale,
  t,
  widget,
}: TransportHostProps & {
  input: string;
  routeId: string;
  now: number | null;
}) {
  const route = useBoatRead(input, () => readBoatRoute(routeId));
  return (
    <ReadView read={route} t={t}>
      {(data) => (
        <widget.RouteDetail data={data} t={t} locale={locale} now={now} />
      )}
    </ReadView>
  );
}

/** One read of the API with its own loading, error and retry state. */
function ReadView<T>({
  read: { state, retry },
  t,
  children,
}: {
  read: { state: ApiReadState<T>; retry: () => void };
  t: Translate;
  children: (data: T) => ReactNode;
}) {
  if (state.status === "loading") {
    return <LoadingView label={t("widgets.transport.loading")} />;
  }
  if (state.status === "error") {
    return (
      <ErrorView
        error={state.error}
        description={t("widgets.transport.error")}
        // A build with no API has nothing to gain from trying again, so the
        // control that could only look live is left out.
        retry={state.error.kind === "unavailable" ? undefined : retry}
        headingLevel={2}
      />
    );
  }
  return children(state.data);
}
