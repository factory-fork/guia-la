import en from "../locales/en.json";
import { NextDepartureCard } from "./next-departure";
import type { Translate } from "./format";
import {
  nextExpired,
  nextInvalid,
  nextLaterService,
  nextNone,
  nextToday,
  nextTomorrow,
} from "./samples";

/** The English catalog with i18next's {{name}} interpolation. */
const t: Translate = (key, options = {}) => {
  const value = key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      en,
    );
  return typeof value === "string"
    ? value.replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
        String(options[name]),
      )
    : key;
};

/** Sunday 09:00 on the samples' pier. */
const NOW = Date.parse("2026-12-06T12:00:00Z");

export default {
  title: "Widgets/Transport/Next departure",
  component: NextDepartureCard,
};
const story = (data: Parameters<typeof NextDepartureCard>[0]["data"]) => ({
  render: () => <NextDepartureCard data={data} t={t} locale="en" now={NOW} />,
});
export const Today = story(nextToday);
export const NoMoreToday = story(nextTomorrow);
export const LaterService = story(nextLaterService);
export const NothingScheduled = story(nextNone);
export const Expired = story(nextExpired);
export const Unavailable = story(nextInvalid);
