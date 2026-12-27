import type { ComponentType, ReactNode } from "react";

import type { Locale, Vehicle } from "@guia-la/core";
import type { LocalServiceData } from "@guia-la/contracts";

import { Icon, type IconName } from "@/components/icon";
import { PageHero } from "@/components/page-hero";
import { Picture } from "@/components/picture";
import { Screen } from "@/components/screen";
import { hasApi, listLocalServices } from "@/data/api";
import { getJourneyDataset } from "@/data/destination";
import {
  PAGE_DRAWINGS,
  VEHICLE_DRAWINGS,
  type Drawing,
} from "@/data/destination-art";
import { useApiRead } from "@/hooks/use-api-read";
import { LocaleProvider } from "@/i18n/provider";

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

/** The drawings the widget has a place for, and this app has the files of. */
interface Art {
  vehicles: Record<Vehicle, ReactNode>;
  icon: (name: keyof typeof ICONS, color: string) => ReactNode;
}

/**
 * The local services widget as this host uses it. As in transport.tsx, the
 * host names the shape it needs instead of importing the widget's own types:
 * only generated files may import a widget package, so the route hands the
 * widget over as a value, and the type-check of that route proves the two
 * fit.
 */
export interface LocalServicesWidget {
  LocalServicesScreen: ComponentType<{
    state: "loading" | "empty" | "error" | "ready";
    t: Translate;
    /** The directory, for state "ready". */
    services?: readonly LocalServiceData[];
    /** The error card's retry. Left out, the card has no button. */
    onRetry?: () => void;
    /** Locale of the dates and prices; the strings come from `t`. */
    locale?: string;
    /** The top of the page, with its one h1; it scrolls with the rest. */
    header?: ReactNode;
    art?: Art;
    /** Where a driver who wants to be listed writes to. */
    joinHref?: string;
  }>;
}

export interface LocalServicesHostProps extends SectionProps {
  locale: Locale;
  widget: LocalServicesWidget;
}

/**
 * The local services host (spec mvp-cotijuba 7): the screen behind the local
 * services widget's route. One bounded read with retry
 * (hooks/use-api-read.ts), mapped onto the widget's screen, which owns every
 * string and the layout. It reads from effects only: a static export renders
 * the loading state and makes no request (spec mvp-cotijuba 6).
 *
 * The page keeps exactly one h1: the title over the drawing, in every state.
 */
export default function LocalServicesHost({
  locale,
  t,
  widget,
}: LocalServicesHostProps) {
  return (
    // Like every screen, the page runs under the route's locale provider:
    // it keeps the document's language in step on web.
    <LocaleProvider locale={locale}>
      <Screen testID="local-services-host">
        <HostBody locale={locale} t={t} widget={widget} />
      </Screen>
    </LocaleProvider>
  );
}

/** The page's small icons, by the names the widget asks for. */
const ICONS = {
  hours: "hours",
  area: "places",
  price: "price",
  call: "call",
  whatsapp: "chat",
} as const satisfies Record<string, IconName>;

/** One vehicle, drawn on a road; the card's own words name it. */
function vehicle(drawing: Drawing): ReactNode {
  return (
    <Picture
      source={drawing}
      alt=""
      style={{ width: 112, height: 84, borderRadius: 20 }}
    />
  );
}

const ART: Art = {
  vehicles: {
    moto: vehicle(VEHICLE_DRAWINGS.moto),
    motorrete: vehicle(VEHICLE_DRAWINGS.motorrete),
  },
  icon: (name, color) => <Icon name={ICONS[name]} color={color} />,
};

function HostBody({ locale, t, widget }: LocalServicesHostProps) {
  const dataset = getJourneyDataset();
  const destination = dataset.ok ? dataset.value.destination : null;
  // The locale is the input: a new one starts a new read, in that locale,
  // and nothing of the previous one stays on screen (spec mvp-cotijuba 4).
  const { state, retry } = useApiRead(
    locale,
    hasApi() ? () => listLocalServices(locale) : null,
  );
  // The bottom bar opens this page, so its top carries no way back.
  const header = (
    <PageHero
      sheet
      title={t("widgets.local-services.title")}
      drawing={
        destination ? PAGE_DRAWINGS[destination.id]?.mototaxi : undefined
      }
      locale={locale}
    />
  );
  const contact = destination?.contact;
  const page = {
    t,
    locale,
    header,
    art: ART,
    joinHref: contact
      ? `mailto:${contact.email}?subject=${encodeURIComponent(
          t("widgets.local-services.join"),
        )}`
      : undefined,
  };

  if (state.status === "loading") {
    return <widget.LocalServicesScreen state="loading" {...page} />;
  }
  if (state.status === "error") {
    return (
      <widget.LocalServicesScreen
        state="error"
        {...page}
        // A build with no API has nothing to gain from trying again, so the
        // control that could only look live is left out.
        onRetry={state.error.kind === "unavailable" ? undefined : retry}
      />
    );
  }
  // The screen scrolls the directory itself, so nothing may wrap it in
  // another scroller. The call is the screen's own too: `onCall` is left
  // unset, so the widget opens the tel: link.
  return (
    <widget.LocalServicesScreen
      state={state.data.length === 0 ? "empty" : "ready"}
      {...page}
      services={state.data}
    />
  );
}
