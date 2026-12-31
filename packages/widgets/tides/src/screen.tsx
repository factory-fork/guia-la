import type { ReactNode } from "react";

import { EmptyState, ErrorState, OfflineBanner, Skeleton } from "@guia-la/ui";

import { TidesPanel, type Translate } from "./tides-panel";
import { useTides, type TideLoader } from "./use-tides";
import type { WeatherLink } from "./weather-card";

export type TidesScreenProps = {
  /**
   * The app's i18next `t`. It is typed by its one-argument form, which the
   * generated route stub's TFunction satisfies; interpolation values reach it
   * as its options object at runtime (see `Translate`).
   */
  t: (key: string) => string;
  /**
   * Phase 06 compose placeholder: the generated route stub renders a fixed
   * state until the route is wired to a loader. Ignored when `load` is set.
   */
  state?: "loading" | "empty" | "error" | "offline";
  /** Reads the destination's tide answer through the API client. */
  load?: TideLoader;
  /** Number and date formatting locale; the strings come from `t`. */
  locale?: string;
  deadlineMs?: number;
  /** The API's time, kept current by the host; null while it is unknown. */
  now?: number | null;
  /** The host's own top of the page, with the page's one h1. */
  header?: ReactNode;
  /** The host's weather page, linked from a card under the tides. */
  weather?: WeatherLink;
};

export function TidesScreen({
  t,
  state = "empty",
  load,
  locale,
  deadlineMs,
  now,
  header,
  weather,
}: TidesScreenProps) {
  if (load !== undefined) {
    return (
      <LoadedTides
        t={t as Translate}
        load={load}
        locale={locale}
        deadlineMs={deadlineMs}
        now={now}
        header={header}
        weather={weather}
      />
    );
  }
  const message = t(`widgets.tides.${state}`);
  // The page's one h1 is the host's, when it brings its own top.
  const headingLevel = header === undefined ? 1 : 2;
  switch (state) {
    case "loading":
      return <Skeleton label={message} />;
    case "empty":
      return <EmptyState title={message} headingLevel={headingLevel} />;
    case "error":
      return <ErrorState title={message} headingLevel={headingLevel} />;
    case "offline":
      return <OfflineBanner message={message} />;
  }
}

function LoadedTides({
  t,
  load,
  locale,
  deadlineMs,
  now,
  header,
  weather,
}: Pick<
  TidesScreenProps,
  "locale" | "deadlineMs" | "now" | "header" | "weather"
> & {
  t: Translate;
  load: TideLoader;
}) {
  const { view, retry } = useTides(load, deadlineMs, now);
  return (
    <TidesPanel
      view={view}
      t={t}
      locale={locale}
      onRetry={retry}
      now={now}
      header={header}
      weather={weather}
    />
  );
}
