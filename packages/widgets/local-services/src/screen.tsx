import {
  VEHICLES,
  WEEKDAYS,
  type DriverDetails,
  type LocalServiceData,
  type Vehicle,
} from "@guia-la/contracts";
import {
  Chip,
  Column,
  Columns,
  EmptyState,
  ErrorState,
  FitColumn,
  Heading,
  hoverFeedback,
  inset,
  MIN_HIT_TARGET,
  OfflineBanner,
  PageColumn,
  Skeleton,
  TabPanel,
  Tabs,
  Text,
  textWidth,
  useTheme,
  WrapGrid,
} from "@guia-la/ui";
import { useId, useRef, useState, type ReactNode } from "react";
import { Linking, Pressable, ScrollView, View } from "react-native";

import { telHref, whatsappHref } from "./tel";

export type LocalServicesState =
  "loading" | "empty" | "error" | "offline" | "ready";

type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

/** The small pictures the host draws; every one has its words beside it. */
export interface LocalServicesArt {
  vehicles: Record<Vehicle, ReactNode>;
  icon: (
    name: "hours" | "area" | "price" | "call" | "whatsapp",
    color: string,
  ) => ReactNode;
}

export type LocalServicesScreenProps = {
  state: LocalServicesState;
  t: Translate;
  /** The directory, for state "ready". */
  services?: readonly LocalServiceData[];
  /** Shown as a retry button on the error card; omitted means no button. */
  onRetry?: () => void;
  /** Opens a link; defaults to React Native's Linking. User-initiated only. */
  onCall?: (href: string) => unknown;
  /** Locale for dates and prices; defaults to pt-BR, the content locale. */
  locale?: string;
  /** The host's own top of the page, with its one h1. */
  header?: ReactNode;
  art?: LocalServicesArt;
  /** Where a driver who wants to be listed writes to. */
  joinHref?: string;
};

const key = (name: string) => `widgets.local-services.${name}`;

/** The checked-at day, read in UTC so a device clock never shifts it. */
function checkedDay(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

/** Prices are in reais: every destination so far is in Brazil. */
function price(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
  }).format(value);
}

/** "Every day", "Friday to Sunday", or the days one by one. */
function daysText(
  hours: NonNullable<DriverDetails["hours"]>,
  t: Translate,
  locale: string,
): string {
  const at = hours.days.map((day) => WEEKDAYS.indexOf(day)).sort();
  if (at.length === WEEKDAYS.length) return t(key("everyDay"));
  // January 1, 2024 was a Monday.
  const name = (index: number) =>
    new Intl.DateTimeFormat(locale, {
      weekday: at.length > 3 ? "short" : "long",
      timeZone: "UTC",
    }).format(Date.UTC(2024, 0, 1 + index));
  const [first = 0] = at;
  const last = at.at(-1) ?? first;
  const text =
    at.length > 2 && last - first === at.length - 1
      ? t(key("dayRange"), { first: name(first), last: name(last) })
      : at.map(name).join(", ");
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/** What a driver told us, one line each; nothing stands in for the rest. */
function facts(driver: DriverDetails, t: Translate, locale: string) {
  const { hours, area, price_from: from, payments } = driver;
  const pay = [
    ...(from === null
      ? []
      : [t(key("priceFrom"), { price: price(from, locale) })]),
    ...payments.map((payment) => t(key(payment))),
  ].join(", ");
  return [
    ...(hours
      ? [
          {
            icon: "hours" as const,
            text: t(key("hours"), {
              days: daysText(hours, t, locale),
              from: hours.from,
              until: hours.until,
            }),
          },
        ]
      : []),
    ...(area
      ? [{ icon: "area" as const, text: t(key("area"), { area }) }]
      : []),
    ...(pay
      ? [
          {
            icon: "price" as const,
            text: pay.charAt(0).toLocaleUpperCase(locale) + pay.slice(1),
          },
        ]
      : []),
  ];
}

/** A wide button of a card: a call, or a chat. */
function Action({
  label,
  name,
  icon,
  background,
  color,
  onPress,
  testID,
}: {
  label: string;
  /** Whom it reaches, for a screen reader. */
  name: string;
  icon: ReactNode;
  background: string;
  color: string;
  onPress: () => void;
  testID: string;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable
      role="button"
      aria-label={`${label}: ${name}`}
      onPress={onPress}
      testID={testID}
      {...hoverFeedback("card")}
      style={{
        flexGrow: 1,
        flexBasis: 130,
        minHeight: 50,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: tokens.spacing.sm,
        paddingHorizontal: tokens.spacing.md,
        borderRadius: tokens.radius.full,
        backgroundColor: background,
      }}
    >
      {icon}
      <Text variant="label" style={{ color }}>
        {label}
      </Text>
    </Pressable>
  );
}

function ServiceCard({
  service,
  t,
  onCall,
  locale,
  art,
  bright,
}: {
  service: LocalServiceData;
  t: Translate;
  onCall: (href: string) => unknown;
  locale: string;
  art: LocalServicesArt | undefined;
  /** Every other card, so that one person's ends where the next begins. */
  bright: boolean;
}) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const { driver } = service;
  const phone = service.contact?.phone;
  const tel = telHref(phone);
  const chat = driver?.whatsapp ? whatsappHref(phone) : null;
  const attempt = useRef(0);
  const [failure, setFailure] = useState<{
    reason: "callFailed" | "whatsappFailed";
    attempt: number;
  } | null>(null);
  async function contact(href: string) {
    const current = ++attempt.current;
    setFailure(null);
    try {
      await onCall(href);
    } catch {
      if (current === attempt.current) {
        setFailure({
          reason: href === tel ? "callFailed" : "whatsappFailed",
          attempt: current,
        });
      }
    }
  }

  const machine =
    service.name.machineTranslated || service.summary.machineTranslated;
  const original = service.name.fallback || service.summary.fallback;
  const provenance = `${t(key("source"))}: ${service.source} · ${t(
    key("checked"),
  )} ${checkedDay(service.checked_at, locale)}`;
  const color = bright ? colors.onHighlight : colors.text;
  const on = { color };
  return (
    <View
      testID={`local-service-${service.slug}`}
      style={{
        gap: spacing.md,
        padding: spacing.lg,
        borderRadius: radius.xl,
        backgroundColor: bright ? colors.highlight : colors.soft,
      }}
    >
      <View style={{ flexDirection: "row", gap: spacing.md }}>
        <View style={{ flex: 1, gap: spacing.xs }}>
          <Heading level={2} style={on}>
            {service.name.value}
          </Heading>
          <Text style={on}>{service.summary.value}</Text>
        </View>
        {driver ? art?.vehicles[driver.vehicle] : null}
      </View>
      {machine || original ? (
        <View
          style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}
        >
          {machine ? <Chip label={t(key("machineTranslated"))} /> : null}
          {original ? <Chip label={t(key("showingOriginal"))} /> : null}
        </View>
      ) : null}
      {driver ? (
        <View style={{ gap: spacing.sm }}>
          {facts(driver, t, locale).map(({ icon, text }) => (
            <View
              key={icon}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
              }}
            >
              {art?.icon(icon, color)}
              <Text style={{ ...on, flex: 1 }}>{text}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {tel ? (
        <View
          style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}
        >
          <Action
            label={t(key("call"))}
            name={service.name.value}
            icon={art?.icon("call", colors.onBar)}
            background={colors.bar}
            color={colors.onBar}
            onPress={() => void contact(tel)}
            testID={`local-service-call-${service.slug}`}
          />
          {chat ? (
            <Action
              label={t(key("whatsapp"))}
              name={service.name.value}
              icon={art?.icon("whatsapp", colors.bar)}
              background={colors.onBar}
              color={colors.bar}
              onPress={() => void contact(chat)}
              testID={`local-service-whatsapp-${service.slug}`}
            />
          ) : null}
        </View>
      ) : service.contact?.email ? (
        <Text selectable style={on}>
          {t(key("email"))}: {service.contact.email}
        </Text>
      ) : (
        <Text variant="caption" style={on}>
          {t(key("noContact"))}
        </Text>
      )}
      {/* The failure's live region stays mounted while empty, as OfflineBanner
          keeps its own: Android reads a change only inside a region that
          already existed. It is a View, because an empty Text can hold a
          blank line on native. The group closes its gap while the region is
          empty, so the card looks the same as before a failure. */}
      <View style={{ gap: failure ? spacing.md : 0 }}>
        <View
          // Assertive is the level role="alert" implies. This prop is what
          // Android reads; on web react-native-web renders it as aria-live,
          // which overrides the role's level, so polite would have queued the
          // web alert instead of interrupting.
          accessibilityLiveRegion="assertive"
          role={failure ? "alert" : undefined}
        >
          {failure ? (
            // Keyed by attempt: a press that clears and fails at once is one
            // render, and the same words in the same node announce nothing.
            <Text key={failure.attempt} selectable style={on}>
              {t(key(failure.reason))} {phone}
            </Text>
          ) : null}
        </View>
        <Text variant="caption" style={on}>
          {provenance}
        </Text>
      </View>
    </View>
  );
}

const openLink = (href: string) => Linking.openURL(href);

/**
 * Opens a link the visitor pressed and lets no failure out: an opener may
 * throw before it returns a promise as well as reject one. The call itself
 * stays inside the press, where the user gesture is.
 */
function openQuietly(open: (href: string) => unknown, href: string) {
  try {
    void Promise.resolve(open(href)).catch(() => undefined);
  } catch {
    // Thrown before there was a promise to reject.
  }
}

/** At most this many drivers stand beside the page's drawing. */
const FEW = 2;

/**
 * The moto-taxi drivers (08-5, D-31): editorial entries only, no login and no
 * sign-up anywhere (D-13b). Every state is explicit: loading is a skeleton, a
 * failed read is an error card with retry, an empty directory says when a
 * driver appears, and offline is a banner, never a block. A driver has a call
 * button only when the API served a dialable, consented and published phone;
 * nothing about the call is tracked.
 */
export function LocalServicesScreen({
  state,
  t,
  services = [],
  onRetry,
  onCall = openLink,
  locale = "pt-BR",
  header,
  art,
  joinHref,
}: LocalServicesScreenProps) {
  const { tokens } = useTheme();
  const { spacing, colors } = tokens;
  const [vehicle, setVehicle] = useState<Vehicle | "all">("all");
  const panel = useId();
  // The page's one h1 is the host's, when it brings its own top.
  const headingLevel = header === undefined ? 1 : 2;
  // One column on a phone. From a tablet the title stands left of what
  // follows it, its drawing small enough to leave the drivers in view; the
  // order stays the phone's.
  const top = (beside: ReactNode) =>
    header === undefined ? (
      beside
    ) : (
      <Columns {...inset}>
        <FitColumn ratio={0.55}>{header}</FitColumn>
        <Column>{beside}</Column>
      </Columns>
    );
  const page = (body: ReactNode) =>
    header === undefined ? (
      body
    ) : (
      <ScrollView>
        <PageColumn>
          {top(<View style={{ padding: spacing.lg }}>{body}</View>)}
        </PageColumn>
      </ScrollView>
    );
  const join = joinHref ? (
    <Pressable
      role="link"
      testID="local-services-join"
      {...hoverFeedback("link")}
      onPress={() => openQuietly(onCall, joinHref)}
      style={{ justifyContent: "center", minHeight: MIN_HIT_TARGET }}
    >
      <Text
        variant="label"
        style={{ color: colors.primary, textDecorationLine: "underline" }}
      >
        {t(key("join"))}
      </Text>
    </Pressable>
  ) : null;
  if (state === "loading") return page(<Skeleton label={t(key("loading"))} />);
  if (state === "offline") {
    return page(<OfflineBanner message={t(key("offline"))} />);
  }
  if (state === "error") {
    return page(
      <ErrorState
        title={t(key("error"))}
        retryLabel={onRetry ? t(key("retry")) : undefined}
        onRetry={onRetry}
        headingLevel={headingLevel}
      />,
    );
  }
  if (state === "empty" || services.length === 0) {
    return page(
      <View style={{ gap: spacing.md }}>
        <EmptyState
          title={t(key("empty"))}
          description={t(key("emptyHint"))}
          headingLevel={headingLevel}
        />
        {join}
      </View>,
    );
  }
  const kinds = VEHICLES.filter((kind) =>
    services.some(({ driver }) => driver?.vehicle === kind),
  );
  const open = vehicle !== "all" && kinds.includes(vehicle) ? vehicle : "all";
  const cards = services
    .filter(({ driver }) => open === "all" || driver?.vehicle === open)
    .map((service, index) => (
      <ServiceCard
        key={JSON.stringify([
          service.id,
          service.contact?.phone,
          service.driver?.whatsapp,
        ])}
        service={service}
        t={t}
        onCall={onCall}
        locale={locale}
        art={art}
        bright={index % 2 === 0}
      />
    ));
  const choose = (
    <>
      {header === undefined ? (
        <Heading level={1}>{t(key("title"))}</Heading>
      ) : null}
      {kinds.length > 1 ? (
        <View {...textWidth}>
          <Tabs
            short
            label={t(key("filter"))}
            items={(["all", ...kinds] as const).map((id) => ({
              id,
              label: t(key(id)),
            }))}
            selected={open}
            onSelect={setVehicle}
            panel={panel}
          />
        </View>
      ) : null}
      <Text {...textWidth}>{t(key("intro"))}</Text>
    </>
  );
  // So few that they fit beside the drawing, which would have nothing there
  // but a line of text.
  const few = services.length <= FEW;
  // As many drivers side by side as fit, all equally wide.
  const grid = (
    // The only card beside the drawing gets the whole column.
    <WrapGrid
      min={few && cards.length === 1 ? 400 : 300}
      style={{ gap: spacing.md }}
    >
      {cards}
    </WrapGrid>
  );
  const drivers = (
    <>
      {kinds.length > 1 ? (
        <TabPanel id={panel} selected={open}>
          {grid}
        </TabPanel>
      ) : (
        grid
      )}
      {join}
      <Text
        variant="caption"
        {...textWidth}
        style={{ color: colors.textMuted }}
      >
        {t(key("joinNote"))}
      </Text>
    </>
  );
  return (
    // A long directory scrolls on native; a plain View would clip it.
    <ScrollView testID="local-services-directory">
      <PageColumn>
        {top(
          <View
            style={{
              gap: spacing.md,
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.lg,
              paddingBottom: few ? spacing.lg : 0,
            }}
          >
            {choose}
            {few ? drivers : null}
          </View>,
        )}
        {few ? null : (
          <View
            style={{
              gap: spacing.md,
              paddingHorizontal: spacing.lg,
              paddingTop: spacing.md,
              paddingBottom: spacing.lg,
            }}
          >
            {drivers}
          </View>
        )}
      </PageColumn>
    </ScrollView>
  );
}
