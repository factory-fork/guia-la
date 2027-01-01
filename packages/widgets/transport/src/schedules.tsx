// The timetables (08-3b, redrawn for issue #226): the routes to pick from,
// and one route's day and week. They render GET /boats/schedules and GET
// /boats/routes/:routeId as the server computed them: weekdays, validity,
// upcoming exceptions and the listed days. Nothing here decides which day it
// is; a boat has left when the server says so, or when its instant passes
// while the page is open.
import type {
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
} from "@guia-la/contracts";
import {
  Chip,
  formatBRL,
  EmptyState,
  Heading,
  Pressable,
  TabPanel,
  Tabs,
  Text,
  useTheme,
  View,
  hoverFeedback,
} from "@guia-la/ui";
import { useId, useState } from "react";

import {
  dayLabel,
  tripNotes,
  formatCheckedAt,
  formatLocalDate,
  k,
  type Translate,
} from "./format";
import { timeLeft } from "./time-left";

interface Shared {
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
}

const routeName = (r: { route_from: string; route_to: string }, t: Translate) =>
  t(k("route"), { from: r.route_from, to: r.route_to });

function unavailableText(
  data: {
    reason: "schedule_expired" | "schedule_invalid";
    valid_until: string | null;
  },
  t: Translate,
  locale: string,
): string {
  return data.reason === "schedule_expired" && data.valid_until !== null
    ? t(k("next.expired"), { date: formatLocalDate(data.valid_until, locale) })
    : t(k("next.invalid"));
}

/** One schedule: weekdays, validity, changes and provenance. */
function ScheduleSummary({
  schedule,
  timeZone,
  t,
  locale,
}: Shared & { schedule: BoatSchedulePayload; timeZone: string }) {
  const { tokens } = useTheme();
  const muted = { color: tokens.colors.textMuted };
  const upcoming = schedule.validity === "upcoming";
  return (
    <View style={{ gap: 2 }}>
      <Text variant="bodySmall" style={muted}>
        {[
          t(k("operator"), { operator: schedule.operator }),
          ...tripNotes(schedule, t, locale),
          ...(schedule.payments?.length
            ? [
                t(k("fare.payment"), {
                  methods: schedule.payments
                    .map((method) => t(k("fare." + method)))
                    .join(", "),
                }),
              ]
            : []),
          schedule.days.map((d) => t(k("weekday." + d))).join(", "),
          t(k(upcoming ? "schedules.startsOn" : "schedules.validUntil"), {
            date: formatLocalDate(
              upcoming ? schedule.valid_from : schedule.valid_until,
              locale,
            ),
          }),
          // The week above may end before these boats begin.
          ...(upcoming ? [schedule.departures.join(", ")] : []),
          ...(schedule.exceptions.length > 0
            ? [
                t(k("schedules.changes"), {
                  count: schedule.exceptions.length,
                }),
              ]
            : []),
        ].join(" · ")}
      </Text>
      <Text variant="caption" style={muted}>
        {t(k("provenance"), {
          source: schedule.source,
          date: formatCheckedAt(schedule.checked_at, locale, timeZone),
        })}
      </Text>
    </View>
  );
}

export interface RoutePickerProps extends Shared {
  data: BoatScheduleListData;
  /** The open route: the server's route_id. */
  selected: string | null;
  onSelect: (routeId: string) => void;
  /** The id of the TabPanel in which the host shows the open route. */
  panel?: string;
}

/** The routes as one switch, named by where the boat leaves from. */
export function RoutePicker({
  data,
  t,
  locale,
  selected,
  onSelect,
  panel,
}: RoutePickerProps) {
  const { tokens } = useTheme();
  const heading = t(k("schedules.heading"));
  if (!data.data_available) {
    return (
      <EmptyState
        title={heading}
        description={unavailableText(data, t, locale)}
        headingLevel={2}
      />
    );
  }
  if (data.routes.length === 0) {
    return <EmptyState title={t(k("schedules.empty"))} headingLevel={2} />;
  }
  // Two routes from one place need their full names to be told apart.
  const starts = data.routes.map((route) => route.route_from);
  const short = new Set(starts).size === starts.length;
  return (
    <View style={{ gap: tokens.spacing.md }}>
      <Heading level={2}>{heading}</Heading>
      <Tabs
        label={heading}
        items={data.routes.map((route) => ({
          id: route.route_id,
          label: short
            ? t(k("schedules.from"), { from: route.route_from })
            : routeName(route, t),
        }))}
        selected={selected}
        onSelect={onSelect}
        panel={panel}
      />
    </View>
  );
}

export interface RouteDetailProps extends Shared {
  data: BoatRouteData;
  /** The API's time, in milliseconds, kept current by the host; null while unknown. */
  now: number | null;
}

type Available = Extract<BoatRouteData, { data_available: true }>;
type Day = Available["days"][number];

/** One fare table per checked schedule, including unconfirmed categories. */
function FareTable({
  schedules,
  t,
  locale,
}: Shared & { schedules: BoatSchedulePayload[] }) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.lg }}>
      {schedules.map((s) => {
        const fares = s.fares;
        if (!fares) return null;
        return (
          <View key={s.schedule_id} style={{ gap: tokens.spacing.sm }}>
            <Heading level={3}>
              {[s.operator, ...tripNotes(s, t, locale)].join(" · ")}
            </Heading>
            <Text variant="bodySmall">{s.departures.join(", ")}</Text>
            {(["weekday", "saturday", "sunday", "holiday"] as const).map(
              (day) => {
                const amount = fares.rates[day];
                return (
                  <Text key={day}>
                    {t(k("fare." + day)) +
                      " · " +
                      (amount === undefined
                        ? t(k("fare.unknown"))
                        : formatBRL(amount, locale))}
                  </Text>
                );
              },
            )}
            <Text variant="caption">
              {t(k("provenance"), {
                source: fares.source,
                date: formatCheckedAt(fares.checkedAt, locale, "UTC"),
              }) +
                " · " +
                t(k("schedules.validUntil"), {
                  date: formatCheckedAt(fares.validUntil, locale, "UTC"),
                })}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function localDateIn(timeZone: string, now: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function RouteDetail({ data, t, locale, now }: RouteDetailProps) {
  const { tokens } = useTheme();
  const [choice, setView] = useState<"today" | "week" | "fares">("today");
  const panel = useId();
  if (!data.data_available) {
    return (
      <EmptyState
        title={
          data.route === null
            ? t(k("schedules.heading"))
            : routeName(data.route, t)
        }
        description={unavailableText(data, t, locale)}
        headingLevel={3}
      />
    );
  }
  const asOf =
    now === null
      ? data.local_date
      : [data.local_date, localDateIn(data.timezone, now)].sort().at(-1)!;
  const priced = data.schedules.filter(
    (s) =>
      s.fares !== undefined &&
      s.fares.checkedAt <= asOf &&
      asOf <= s.fares.validUntil,
  );
  const hasFares = priced.length > 0;
  const view = choice === "fares" && !hasFares ? "today" : choice;
  const today = data.days.find((day) => day.day === "today");
  return (
    <View style={{ gap: tokens.spacing.lg }}>
      <Text>{routeName(data.route, t)}</Text>
      <Tabs
        look="line"
        label={t(k("detail.view"))}
        items={[
          { id: "today", label: t(k("day.today")) },
          { id: "week", label: t(k("detail.heading")) },
          ...(hasFares
            ? [{ id: "fares" as const, label: t(k("fare.heading")) }]
            : []),
        ]}
        selected={view}
        onSelect={setView}
        panel={panel}
      />
      <TabPanel id={panel} selected={view}>
        {view === "fares" ? (
          <FareTable schedules={priced} t={t} locale={locale} />
        ) : view === "today" ? (
          today === undefined ? (
            <Text>{t(k("detail.noService"))}</Text>
          ) : (
            <Today
              day={today}
              next={data.days.find(
                (day) => day.day !== "today" && day.departures.length > 0,
              )}
              t={t}
              locale={locale}
              now={now}
            />
          )
        ) : (
          <Week days={data.days} t={t} locale={locale} now={now} />
        )}
      </TabPanel>
      <View style={{ gap: tokens.spacing.sm }}>
        {data.schedules.map((schedule) => (
          <ScheduleSummary
            key={schedule.schedule_id}
            schedule={schedule}
            timeZone={data.timezone}
            t={t}
            locale={locale}
          />
        ))}
      </View>
    </View>
  );
}

const hasLeft = (d: Day["departures"][number], now: number | null) =>
  d.departed || (now !== null && Date.parse(d.departs_at) < now);

function Today({
  day,
  next,
  t,
  locale,
  now,
}: Shared & { day: Day; next: Day | undefined; now: number | null }) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const [open, setOpen] = useState(false);
  const gone = day.departures.filter((d) => hasLeft(d, now));
  const coming = day.departures.filter((d) => !hasLeft(d, now));
  const several = new Set(day.departures.map((d) => d.operator)).size > 1;
  const figures = { fontVariant: ["tabular-nums" as const] };
  const dot = (color: string) => (
    <View
      style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: color }}
    />
  );
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
  };
  return (
    <View testID="today" style={{ gap: spacing.xs }}>
      {day.exception ? (
        <Chip label={t(k("detail.changed"))} tone="warning" />
      ) : null}
      {day.departures.length === 0 ? (
        <Text>{t(k("detail.noService"))}</Text>
      ) : null}
      {gone.length > 0 ? (
        <Pressable
          testID="gone"
          {...hoverFeedback("card")}
          role="button"
          aria-expanded={open}
          onPress={() => setOpen(!open)}
          style={{ ...row, backgroundColor: colors.soft }}
        >
          {dot(colors.textMuted)}
          <Text variant="label" style={{ flex: 1 }}>
            {t(k("detail.gone"), { count: gone.length })}
          </Text>
          <Text
            variant="label"
            style={{
              color: colors.primary,
              textDecorationLine: "underline",
            }}
          >
            {t(k(open ? "detail.hide" : "detail.show"))}
          </Text>
        </Pressable>
      ) : null}
      <View role="list" style={{ gap: spacing.xs }}>
        {(open ? gone : []).map((d) => (
          <View key={d.departs_at + d.schedule_id} role="listitem" style={row}>
            {dot(colors.soft)}
            <Text
              variant="heading"
              style={{ ...figures, flex: 1, color: colors.textMuted }}
            >
              {d.local_time}
            </Text>
            <Text
              variant="bodySmall"
              style={{
                color: colors.textMuted,
                flexShrink: 1,
                textAlign: "right",
              }}
            >
              {[
                ...(several ? [d.operator] : []),
                ...tripNotes(d, t, locale),
                t(k("detail.departed")),
              ].join(" · ")}
            </Text>
          </View>
        ))}
        {coming.map((d, index) => {
          const first = index === 0;
          const last = index === coming.length - 1;
          const color = first ? colors.onHighlight : colors.text;
          const notes = [
            ...tripNotes(d, t, locale),
            ...(several ? [d.operator] : []),
            ...(now !== null && (first || !last)
              ? [timeLeft(d.departs_at, now, t)]
              : []),
            ...(last ? [t(k("left.last"))] : []),
          ];
          return (
            <View
              key={d.departs_at + d.schedule_id}
              role="listitem"
              testID={first ? "next-row" : undefined}
              style={{
                ...row,
                minHeight: first ? 72 : row.minHeight,
                backgroundColor: first ? colors.next : "transparent",
              }}
            >
              {dot(first ? colors.onHighlight : colors.primary)}
              <Text
                style={{
                  ...figures,
                  color,
                  fontWeight: "700",
                  fontSize: first ? 34 : 22,
                  lineHeight: first ? 40 : 28,
                  letterSpacing: -0.8,
                }}
              >
                {d.local_time}
              </Text>
              <Text
                variant="label"
                style={{ flex: 1, textAlign: "right", color }}
              >
                {notes.join(" · ")}
              </Text>
            </View>
          );
        })}
      </View>
      {day.departures.length > 0 && coming.length === 0 ? (
        <Text style={{ paddingTop: spacing.sm }}>{t(k("next.noneToday"))}</Text>
      ) : null}
      {coming.length === 0 && next?.departures[0] ? (
        <Text variant="heading">
          {dayLabel(next, t, locale) + ", " + next.departures[0].local_time}
        </Text>
      ) : null}
    </View>
  );
}

function Week({
  days,
  t,
  locale,
  now,
}: Shared & { days: readonly Day[]; now: number | null }) {
  const { tokens } = useTheme();
  const { colors, spacing } = tokens;
  return (
    <View
      testID="week"
      style={{
        paddingHorizontal: spacing.lg,
        borderRadius: tokens.radius.lg,
        backgroundColor: colors.soft,
      }}
    >
      {days.map((day, index) => {
        // A day with more than one operator names each boat's own.
        const several = new Set(day.departures.map((d) => d.operator)).size > 1;
        return (
          <View
            key={day.local_date}
            style={{
              gap: spacing.xs,
              paddingVertical: spacing.md,
              borderColor: colors.border,
              borderTopWidth: index > 0 ? 1 : 0,
            }}
          >
            <Heading level={3}>{dayLabel(day, t, locale)}</Heading>
            {day.exception ? (
              <Chip label={t(k("detail.changed"))} tone="warning" />
            ) : null}
            {day.departures.length === 0 ? (
              <Text variant="bodySmall">{t(k("detail.noService"))}</Text>
            ) : (
              <View
                role="list"
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  columnGap: spacing.lg,
                  rowGap: spacing.xs,
                }}
              >
                {day.departures.map((d) => {
                  const left = hasLeft(d, now);
                  const name = [
                    several ? d.local_time + " " + d.operator : d.local_time,
                    ...tripNotes(d, t, locale),
                  ].join(" · ");
                  return (
                    <Text
                      key={d.departs_at + d.schedule_id}
                      role="listitem"
                      aria-label={
                        left ? `${name}, ${t(k("detail.departed"))}` : undefined
                      }
                      style={{
                        fontVariant: ["tabular-nums"],
                        color: left ? colors.textMuted : colors.text,
                        textDecorationLine: left ? "line-through" : "none",
                      }}
                    >
                      {name}
                    </Text>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
