import { useEffect, useRef, useState } from "react";

import type { ApiResult } from "@guia-la/api-client";
import type { WeatherData } from "@guia-la/contracts";

import { hasApi, readWeather } from "@/data/api";
import { useApiRead } from "@/hooks/use-api-read";
import { presentHour, type Weather, type WeatherHour } from "@/lib/weather";
import { isOnline, subscribeOnline } from "@/lib/net";

export type WeatherState =
  | { status: "loading" }
  | { status: "unavailable"; retry: () => void }
  | {
      status: "ready";
      data: Weather;
      /** The hour that holds `now`. */
      hour: WeatherHour;
      /** The server's time, or the answer's own while that is unknown. */
      now: number;
    };

type Answer = Extract<ApiResult<WeatherData>, { ok: true }>;

const HOUR_MS = 3_600_000;
const TICK_MS = 15_000;
/**
 * The API's job asks for a forecast at 17 minutes past each hour (WEATHER_CRON
 * in apps/api) and may retry for a minute and a half. By 20 past the new one
 * is there.
 */
const REFRESHED_MS = 20 * 60_000;

/** A failed answer rejects, so that a failed refresh changes nothing. */
async function readAnswer(): Promise<Answer> {
  const result = await readWeather();
  if (result.ok) return result;
  const { code, message, requestId } = result.error;
  throw new Error(
    `API ${result.status} ${code}: ${message} (request ${requestId})`,
  );
}

/**
 * The time by an answer alone: when it was made, and how long the page has had
 * it. Only for while the server's time is unknown. Without the count, a page
 * whose time never comes would show its forecast for ever. If the phone
 * sleeps, useServerClock notices and the forecast is read again.
 */
function useAnswerTime(answer: Answer | null): number | null {
  const [held, setHeld] = useState<{ answer: Answer; ms: number } | null>(null);
  useEffect(() => {
    if (answer === null) return;
    const start = performance.now();
    const timer = setInterval(
      () => setHeld({ answer, ms: performance.now() - start }),
      TICK_MS,
    );
    return () => clearInterval(timer);
  }, [answer]);
  if (answer === null) return null;
  const ms = held?.answer === answer ? held.ms : 0;
  return Date.parse(answer.meta.generated_at) + ms;
}

/**
 * The forecast at the server's present time. The page passes what its own
 * useServerClock says, so that no second clock asks the API.
 *
 * It is read again when the hour or the day changes, when the API's hourly job
 * is done, and when it expires. A
 * read that fails leaves the forecast we have, which holds the coming hours
 * too, but never past its `expires_at`.
 */
export function useWeather({
  now,
  reads,
}: Readonly<{ now: number | null; reads: string }>): WeatherState {
  const { state, retry, refresh } = useApiRead(
    `weather ${reads}`,
    hasApi() ? readAnswer : null,
  );
  const [online, setOnline] = useState(isOnline);
  useEffect(
    () =>
      subscribeOnline((next) => {
        setOnline(next);
        if (next) refresh();
      }),
    [refresh],
  );
  const loaded = state.status === "loaded" ? state.data : null;
  const read = online ? loaded : null;
  // A new day starts a new read; the last answer stands in until it comes.
  const [last, setLast] = useState<Answer | null>(null);
  if (read !== null && read !== last) setLast(read);
  // Without the server's time nobody knows how old the last answer is.
  const answer = online ? (read ?? (now === null ? null : last)) : null;

  // It counts on while the phone is offline: the same answer may be shown
  // again once the signal is back.
  const answerTime = useAnswerTime(now === null ? loaded : null);
  const time = now ?? answerTime;
  const data = answer?.data.data_available ? answer.data : null;
  const expired =
    data !== null && time !== null && time > Date.parse(data.expires_at);

  const hourNumber = time === null ? null : Math.floor(time / HOUR_MS);
  const refreshNumber =
    time === null ? null : Math.floor((time - REFRESHED_MS) / HOUR_MS);
  const seen = useRef({ reads, hourNumber, refreshNumber, expired, answer });
  useEffect(() => {
    const before = seen.current;
    seen.current = { reads, hourNumber, refreshNumber, expired, answer };
    // New `reads` have started a read already, and a time that only now
    // became known is not a new hour.
    if (before.reads !== reads) return;
    if (before.hourNumber === null || hourNumber === null) return;
    const ranOut = expired && !before.expired && before.answer === answer;
    const turned =
      before.hourNumber !== hourNumber ||
      before.refreshNumber !== refreshNumber;
    if (turned || ranOut) refresh();
  }, [reads, hourNumber, refreshNumber, expired, answer, refresh]);

  const hour =
    data !== null && time !== null && !expired
      ? presentHour(data.hours, time)
      : null;
  if (data !== null && time !== null && hour !== null)
    return { status: "ready", data, hour, now: time };
  return state.status === "loading"
    ? { status: "loading" }
    : { status: "unavailable", retry };
}
