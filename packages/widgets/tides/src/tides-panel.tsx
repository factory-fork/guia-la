import {
  Band,
  BandTime,
  Card,
  Column,
  Columns,
  ErrorState,
  Heading,
  hoverFeedback,
  inset,
  MIN_HIT_TARGET,
  Skeleton,
  Text,
  useTheme,
} from "@guia-la/ui";
import { Fragment, type ReactNode } from "react";
import {
  Linking,
  Platform,
  Pressable,
  type TextStyle,
  View,
} from "react-native";

import {
  formatClock,
  formatDay,
  formatHeight,
  formatInstant,
  formatLocalDate,
  formatTableHeight,
  localDateOf,
  type TidesView,
} from "./view";
import { WeatherCard, type WeatherLink } from "./weather-card";

export type Translate = (
  key: string,
  params?: Record<string, string>,
) => string;

const BAR_MIN = 8;
const BAR_RANGE = 72;
/**
 * At most this many bars are drawn, so the fixed 2 px gaps leave room for the
 * bars in a 320 px wide screen's card. A denser day is drawn every n-th
 * sample; the highs and lows still come from every sample.
 */
const MAX_BARS = 48;

function chartPoints<T>(points: readonly T[]): T[] {
  const step = Math.ceil(points.length / MAX_BARS);
  return points.filter((_, index) => index % step === 0);
}

/**
 * What the tides screen shows for one view: a curve always with its source,
 * station, checked-at and validity; a published table as the list it is, with
 * its credit and where it holds; an unavailable state that names why and never
 * carries a value; an error with retry. Strings arrive translated.
 */
export function TidesPanel({
  view,
  t,
  locale,
  onRetry,
  now = null,
  header,
  weather,
}: {
  view: TidesView;
  t: Translate;
  locale?: string;
  onRetry: () => void;
  /** The API's time, in milliseconds; nothing is counted without it. */
  now?: number | null;
  /** The page's own top, with its h1; the plain title when there is none. */
  header?: ReactNode;
  /** Where the weather page is; without it the panel has no weather card. */
  weather?: WeatherLink;
}) {
  const { tokens } = useTheme();
  // With nothing to stand on the left there is no left column.
  const top = header || (view.kind === "table" && now !== null);
  return (
    // One column on a phone, in this order. On a computer the title and the
    // next tide stand left of the day's tides and the weather.
    <Columns from="wide" {...inset}>
      {top ? (
        <Column>
          {header}
          {view.kind === "table" && now !== null ? (
            <NextTide view={view} t={t} locale={locale} now={now} />
          ) : null}
        </Column>
      ) : null}
      <Column>
        <View style={{ gap: tokens.spacing.md, padding: tokens.spacing.lg }}>
          {header ? null : (
            <Heading level={1}>{t("widgets.tides.title")}</Heading>
          )}
          {view.kind === "loading" ? (
            <Skeleton label={t("widgets.tides.loading")} height={96} />
          ) : view.kind === "error" ? (
            <ErrorState
              title={t("widgets.tides.error")}
              retryLabel={t("widgets.tides.retry")}
              onRetry={onRetry}
            />
          ) : view.kind === "unavailable" ? (
            <Card>
              <Heading level={2} size={3}>
                {view.reason === "expired" && view.unavailableAfter !== null
                  ? t("widgets.tides.unavailable.expired", {
                      date: formatInstant(
                        view.unavailableAfter,
                        view.timezone,
                        locale,
                      ),
                    })
                  : t(`widgets.tides.unavailable.${view.reason}`)}
              </Heading>
              {view.lastGoodFetchAt !== null ? (
                <Text
                  variant="bodySmall"
                  style={{ color: tokens.colors.textMuted }}
                >
                  {t("widgets.tides.lastGood", {
                    date: formatInstant(
                      view.lastGoodFetchAt,
                      view.timezone,
                      locale,
                    ),
                  })}
                </Text>
              ) : null}
              <Text
                variant="bodySmall"
                style={{ color: tokens.colors.textMuted }}
              >
                {t("widgets.tides.noFallback")}
              </Text>
            </Card>
          ) : view.kind === "table" ? (
            <Table view={view} t={t} locale={locale} now={now} />
          ) : (
            <Curve view={view} t={t} locale={locale} />
          )}
          {weather ? <WeatherCard t={t} weather={weather} /> : null}
        </View>
      </Column>
    </Columns>
  );
}

type TableView = Extract<TidesView, { kind: "table" }>;

const nextTide = (view: TableView, now: number) =>
  view.tides.find((tide) => Date.parse(tide.at) >= now);

/**
 * The next high or low, large. The water rises until a high and falls until a
 * low: that much a table says. How high it is now, it doesn't.
 */
function NextTide({
  view,
  t,
  locale,
  now,
}: {
  view: TableView;
  t: Translate;
  locale?: string;
  now: number;
}) {
  const { tokens } = useTheme();
  const on = { color: tokens.colors.onBar };
  const next = nextTide(view, now);
  const tomorrow = next === undefined ? view.nextDayTide : null;
  const shown = next ?? tomorrow;
  const last = view.tides.at(-1);
  const left = shown
    ? Math.max(0, Math.floor((Date.parse(shown.at) - now) / 60_000))
    : 0;
  const hours = Math.floor(left / 60);
  const minutes = String(left % 60);
  const station = t("widgets.tides.tableStation", {
    station: view.table.station,
  });
  const turnLabel = (tide: { turn: "high" | "low" | null }) =>
    t(
      tide.turn === null
        ? "widgets.tides.next.next"
        : tide.turn === "high"
          ? "widgets.tides.next.rising"
          : "widgets.tides.next.falling",
    );
  return (
    <Band testID="next-tide">
      {shown ? (
        <>
          <Heading level={2} size={3} style={on}>
            {tomorrow ? t("widgets.tides.next.tomorrow") : turnLabel(shown)}
          </Heading>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "baseline",
              columnGap: tokens.spacing.md,
            }}
          >
            <BandTime>{shown.localTime}</BandTime>
            <Text variant="bodySmall" style={on}>
              {station}
            </Text>
          </View>
          <Text variant="heading" style={{ color: tokens.colors.next }}>
            {[
              ...(tomorrow && shown.turn !== null
                ? [
                    t(
                      shown.turn === "high"
                        ? "widgets.tides.high"
                        : "widgets.tides.low",
                    ),
                  ]
                : []),
              hours > 0
                ? t("widgets.tides.next.hours", {
                    hours: String(hours),
                    minutes,
                  })
                : left > 0
                  ? t("widgets.tides.next.minutes", { minutes })
                  : t("widgets.tides.next.now"),
              t("widgets.tides.height", {
                height: formatTableHeight(shown.heightM, locale),
              }),
            ].join(", ")}
          </Text>
        </>
      ) : last ? (
        <>
          <Text style={on}>
            {t("widgets.tides.next.lastTide", { time: last.localTime })}
          </Text>
          <Text variant="bodySmall" style={on}>
            {station}
          </Text>
        </>
      ) : null}
    </Band>
  );
}

/** A page elsewhere: an anchor on the web, the system's opener in an app. */
function Credit({ label, url }: { label: string; url: string }) {
  const { tokens } = useTheme();
  const target =
    Platform.OS === "web"
      ? {
          href: url,
          hrefAttrs: { rel: "noopener noreferrer", target: "_blank" },
        }
      : { onPress: () => void Linking.openURL(url).catch(() => undefined) };
  return (
    <Pressable
      role="link"
      {...target}
      {...hoverFeedback("link")}
      style={{ justifyContent: "center", minHeight: MIN_HIT_TARGET }}
    >
      <Text variant="bodySmall" style={{ color: tokens.colors.primary }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Digits of one width, so the times and heights line up. */
const figures: TextStyle = { fontVariant: ["tabular-nums"] };

/**
 * Where now falls in the day's list: its time in the destination's zone and
 * whether the water rises or falls, from the next turn. No height: a table of
 * highs and lows does not say how high the water is in between.
 */
function NowLine({
  view,
  t,
  locale,
  now,
}: {
  view: TableView;
  t: Translate;
  locale?: string;
  now: number;
}) {
  const { tokens } = useTheme();
  const { colors, spacing } = tokens;
  const ahead = view.tides.find((tide) => Date.parse(tide.at) > now);
  const last = view.tides.at(-1);
  const next = ahead
    ? ahead.turn
    : (view.nextDayTide?.turn ??
      (last?.turn === "high" ? "low" : last?.turn === "low" ? "high" : null));
  // Two highs or two lows in a row: the table leaves out the tide between
  // them, so nobody knows whether the water has turned yet.
  const before = view.tides.findLast((tide) => Date.parse(tide.at) <= now);
  const turn = before?.turn === next ? null : next;
  const label = t(
    turn === "high"
      ? "widgets.tides.next.nowRising"
      : turn === "low"
        ? "widgets.tides.next.nowFalling"
        : "widgets.tides.next.nowOnly",
  );
  return (
    <View
      role="listitem"
      testID="tide-now"
      style={{
        gap: spacing.xs,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
        paddingBottom: spacing.xs,
      }}
    >
      <View style={{ height: 1, backgroundColor: colors.primary }} />
      <Text style={{ color: colors.textMuted, fontSize: 16, lineHeight: 22 }}>
        <Text
          style={{ ...figures, color: colors.textMuted, fontWeight: "700" }}
        >
          {formatClock(now, view.timezone, locale)}
        </Text>{" "}
        {label}
      </Text>
    </View>
  );
}

function Table({
  view,
  t,
  locale,
  now,
}: {
  view: TableView;
  t: Translate;
  locale?: string;
  now: number | null;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const muted = { color: colors.textMuted };
  const { station, publisher, url, license, license_url } = view.table;
  const next = now === null ? undefined : nextTide(view, now);
  // Only in the table of the day that now falls on: a clock can be wrong.
  const nowHere =
    now !== null && localDateOf(now, view.timezone) === view.localDate
      ? now
      : null;
  // The first tide still ahead of now: the now line goes right before it.
  const aheadIndex =
    nowHere === null
      ? -1
      : view.tides.findIndex((tide) => Date.parse(tide.at) > nowHere);
  return (
    <View style={{ gap: spacing.md }}>
      <Heading level={2}>
        {t("widgets.tides.curveHeading", {
          date: formatLocalDate(view.localDate, locale),
        })}
      </Heading>
      <View role="list" style={{ gap: spacing.xs }}>
        {view.tides.map((tide, index) => {
          const on = tide === next;
          const color = on ? colors.onHighlight : colors.text;
          return (
            <Fragment key={tide.at}>
              {nowHere !== null && index === aheadIndex ? (
                <NowLine view={view} t={t} locale={locale} now={nowHere} />
              ) : null}
              <View
                role="listitem"
                testID={on ? "next-tide-row" : undefined}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing.lg,
                  minHeight: 52,
                  paddingHorizontal: spacing.lg,
                  borderRadius: radius.lg,
                  backgroundColor: on ? colors.next : "transparent",
                }}
              >
                <Text
                  style={{
                    ...figures,
                    color,
                    fontSize: 24,
                    lineHeight: 30,
                    fontWeight: "700",
                  }}
                >
                  {tide.localTime}
                </Text>
                <Text variant="label" style={{ flex: 1, color }}>
                  {tide.turn === null
                    ? ""
                    : t(
                        tide.turn === "high"
                          ? "widgets.tides.high"
                          : "widgets.tides.low",
                      )}
                </Text>
                <Text variant="label" style={{ ...figures, color }}>
                  {t("widgets.tides.height", {
                    height: formatTableHeight(tide.heightM, locale),
                  })}
                </Text>
              </View>
            </Fragment>
          );
        })}
        {nowHere !== null && aheadIndex === -1 ? (
          <NowLine view={view} t={t} locale={locale} now={nowHere} />
        ) : null}
      </View>
      <View
        style={{
          gap: spacing.xs,
          padding: spacing.lg,
          borderRadius: radius.lg,
          backgroundColor: colors.soft,
        }}
      >
        <Heading level={3}>
          {t("widgets.tides.tableStation", { station })}
        </Heading>
        <Text variant="bodySmall">{t("widgets.tides.tableDiffers")}</Text>
        <Text variant="bodySmall">{t("widgets.tides.notForNavigation")}</Text>
      </View>
      <View>
        <Text variant="bodySmall" style={muted}>
          {t("widgets.tides.checked", {
            date: formatDay(view.checkedAt, view.timezone, locale),
          })}
        </Text>
        <Text variant="bodySmall" style={muted}>
          {t("widgets.tides.validUntil", {
            date: formatInstant(view.validUntil, view.timezone, locale),
          })}
        </Text>
        <Credit
          label={t("widgets.tides.tableSource", { publisher })}
          url={url}
        />
        <Credit
          label={t("widgets.tides.tableLicense", { license })}
          url={license_url}
        />
      </View>
    </View>
  );
}

function Curve({
  view,
  t,
  locale,
}: {
  view: Extract<TidesView, { kind: "curve" }>;
  t: Translate;
  locale?: string;
}) {
  const { tokens } = useTheme();
  const heights = view.points.map((point) => point.heightM);
  const min = Math.min(...heights);
  const max = Math.max(...heights);
  const span = max - min;
  const muted = { color: tokens.colors.textMuted };
  return (
    <Card style={{ gap: tokens.spacing.sm }}>
      <Heading level={2} size={3}>
        {t("widgets.tides.curveHeading", {
          date: formatLocalDate(view.localDate, locale),
        })}
      </Heading>
      <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
        {t("widgets.tides.chartLabel")}
      </Text>
      <View
        style={{
          alignItems: "flex-end",
          flexDirection: "row",
          gap: 2,
          height: BAR_MIN + BAR_RANGE,
        }}
      >
        {chartPoints(view.points).map((point) => (
          <View
            key={point.localTime}
            testID="tide-bar"
            accessibilityRole="image"
            accessibilityLabel={t("widgets.tides.point", {
              time: point.localTime,
              height: formatHeight(point.heightM, locale),
            })}
            style={{
              backgroundColor: tokens.colors.primary,
              borderRadius: tokens.radius.sm,
              flex: 1,
              height:
                BAR_MIN +
                (span > 0
                  ? ((point.heightM - min) / span) * BAR_RANGE
                  : BAR_RANGE / 2),
            }}
          />
        ))}
      </View>
      {view.extremes.map((extreme) => (
        <View
          key={extreme.localTime}
          style={{ flexDirection: "row", gap: tokens.spacing.sm }}
        >
          <Text variant="label">
            {t(
              extreme.type === "high"
                ? "widgets.tides.high"
                : "widgets.tides.low",
            )}
          </Text>
          <Text variant="body">
            {t("widgets.tides.point", {
              time: extreme.localTime,
              height: formatHeight(extreme.heightM, locale),
            })}
          </Text>
        </View>
      ))}
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.provenance", {
          source: view.source,
          station: view.stationId,
        })}
      </Text>
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.checked", {
          date: formatInstant(view.checkedAt, view.timezone, locale),
        })}
      </Text>
      <Text variant="bodySmall" style={muted}>
        {t("widgets.tides.validUntil", {
          date: formatInstant(view.validUntil, view.timezone, locale),
        })}
      </Text>
    </Card>
  );
}
