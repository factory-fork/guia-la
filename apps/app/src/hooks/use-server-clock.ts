import { useEffect, useState } from "react";

import { hasApi, readServerTime } from "@/data/api";
import { startApiReadAttempt } from "@/hooks/use-api-read";
import { dayIn } from "@/lib/river-day";

const TICK_MS = 15_000;
/** Two ways of counting on one phone never differ this much by themselves. */
const JUMP_MS = 5_000;

const unknown = () => null;

interface Clock {
  now: number | null;
  /** The API's time when the page's reads began. */
  began: number | null;
  /** How often the time was lost. */
  losses: number;
}

/**
 * The present instant by the API's clock, or null while it is unknown. The
 * phone's clock is never asked what time it is (SPEC.md 9): it only counts
 * how long ago the API said so. When that count can't be trusted, because the
 * clock was changed or the phone slept, the time is unknown until the API is
 * asked again. It ticks: a phone may lie on a page for an hour.
 *
 * `earlier` gives the API's time as an earlier screen learned it, or null. It
 * counts until the API answers here, also when it never does.
 *
 * `reads` belongs in the input of every read whose answer says "today" or
 * "next". It changes with the day in `timeZone`, and when the time is lost.
 */
export function useServerClock(
  timeZone: string,
  earlier: () => number | null = unknown,
): {
  now: number | null;
  reads: string;
} {
  const [clock, setClock] = useState<Clock>(() => {
    const now = earlier();
    return { now, began: now, losses: 0 };
  });
  useEffect(() => {
    if (!hasApi()) return;
    const clocks = () => ({ date: Date.now(), steady: performance.now() });
    let answer: { time: number; date: number } | null = null;
    let cancel: (() => void) | null = null;
    let last = clocks();
    let began = last.steady;
    const ask = () => {
      // A request that never ends is given up, so the next tick asks again.
      cancel = startApiReadAttempt(readServerTime, (state) => {
        cancel = null;
        if (state.status !== "loaded") return;
        const { data: time } = state;
        const at = clocks();
        answer = { time, date: at.date };
        const start = time - (at.steady - began);
        setClock(({ losses }) => ({
          now: time,
          began: start,
          losses,
        }));
      });
    };
    const timer = setInterval(() => {
      const next = clocks();
      const jump = next.date - last.date - (next.steady - last.steady);
      last = next;
      if (Math.abs(jump) > JUMP_MS) {
        cancel?.();
        cancel = null;
        answer = null;
        began = next.steady;
        setClock(({ losses }) => ({
          now: null,
          began: null,
          losses: losses + 1,
        }));
      }
      if (answer) {
        const now = answer.time + next.date - answer.date;
        setClock((known) => ({ ...known, now }));
      } else {
        const now = earlier();
        setClock((known) => ({ ...known, now, began: known.began ?? now }));
        if (!cancel) ask();
      }
    }, TICK_MS);
    ask();
    return () => {
      cancel?.();
      clearInterval(timer);
    };
  }, [earlier]);
  const { now, began, losses } = clock;
  const day = now === null ? null : dayIn(timeZone, now);
  const same = day === null || began === null || day === dayIn(timeZone, began);
  return { now, reads: same ? `${losses}` : `${losses} ${day}` };
}
