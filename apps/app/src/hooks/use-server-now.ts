import { useEffect, useRef, useState } from "react";

import { hasApi, readServerTime } from "@/data/api";
import { dayIn } from "@/lib/river-day";

const TICK_MS = 15_000;
/** Two ways of counting on one phone never differ this much by themselves. */
const JUMP_MS = 5_000;

/**
 * The present instant by the API's clock, or null while it is unknown. The
 * phone's clock is never asked what time it is (SPEC.md 9): it only counts
 * how long ago the API said so. When that count can't be trusted, because the
 * clock was changed or the phone slept, the time is unknown until the API is
 * asked again. It ticks: a phone may lie on a page for an hour.
 */
export function useServerNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  const answer = useRef<{ time: number; at: number } | null>(null);
  useEffect(() => {
    if (!hasApi()) return;
    let open = true;
    let asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      try {
        const time = await readServerTime();
        if (!open) return;
        answer.current = { time, at: Date.now() };
        setNow(time);
      } catch {
        // The next tick asks again. The page has its times all the same.
      } finally {
        asking = false;
      }
    };
    const clocks = () => ({ date: Date.now(), steady: performance.now() });
    let last = clocks();
    const timer = setInterval(() => {
      const next = clocks();
      const jump = next.date - last.date - (next.steady - last.steady);
      last = next;
      if (Math.abs(jump) > JUMP_MS) {
        answer.current = null;
        setNow(null);
      }
      const known = answer.current;
      if (known) setNow(known.time + next.date - known.at);
      else void ask();
    }, TICK_MS);
    void ask();
    return () => {
      open = false;
      clearInterval(timer);
    };
  }, []);
  return now;
}

/**
 * Changes when the day in `timeZone` does, for a read whose answer says
 * "today". Empty for the day the page was opened on.
 */
export function useNewDay(timeZone: string, now: number | null): string {
  const [days, setDays] = useState<{ first: string; last: string } | null>(
    null,
  );
  const day = now === null ? null : dayIn(timeZone, now);
  if (day !== null && day !== days?.last) {
    setDays({ first: days?.first ?? day, last: day });
  }
  return !days || days.last === days.first ? "" : days.last;
}
