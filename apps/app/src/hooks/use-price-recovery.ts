import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useIsFocused } from "expo-router";
import { isOnline, subscribeOnline } from "@/lib/net";

/** The waits between reads while prices are missing; after the last, stop. */
const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000];

/** Native has no document; route focus and app state supply visibility there. */
function isVisible(): boolean {
  return (
    typeof document === "undefined" || document.visibilityState !== "hidden"
  );
}

function subscribeVisible(listener: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

/**
 * Reads boats again behind the screen, and only while the page is visible and
 * online: once for a deadline or a return of the connection, and then, for as
 * long as the prices are `stale`, after each growing delay. A refresh that
 * fails changes nothing on the screen, so the delays never depend on one.
 *
 * A stale episode has one timer and one budget; hiding the page or losing the
 * connection pauses it and never starts it over.
 *
 * `expired` says that the stale answer had prices until its deadline, so a
 * read is due at once. A saved timetable is itself the answer to a read that
 * just failed, and waits for the first delay.
 *
 * Returns a refresh for the host, which the next delay counts from too.
 */
export function usePriceRecovery(
  input: string,
  stale: boolean,
  expired: boolean,
  refresh: () => void,
): () => void {
  const focused = useIsFocused();
  // A read that is due, held here while the page is hidden or offline.
  const owed = useRef(false);
  const immediate = useRef(false);
  // When the last read began: the next delay counts from it.
  const last = useRef(0);
  const used = useRef(0);
  useEffect(() => {
    used.current = 0;
    last.current = performance.now();
  }, [input, stale]);

  const ask = useCallback(() => {
    owed.current = false;
    last.current = performance.now();
    refresh();
  }, [refresh]);

  // A new input reads by itself, so it owes nothing of the old one.
  useEffect(
    () => () => {
      owed.current = false;
    },
    [input],
  );

  // Before the effect below, which makes the read when the page may.
  useEffect(() => {
    if (expired) {
      owed.current = true;
      immediate.current = true;
    }
  }, [expired]);

  useEffect(() => {
    let online = isOnline();
    let foreground = AppState.currentState === "active";
    let timer: ReturnType<typeof setTimeout> | undefined;

    const pause = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const resume = () => {
      pause();
      if (!online || !foreground || !focused || !isVisible()) return;
      if (immediate.current || (owed.current && !stale)) {
        immediate.current = false;
        ask();
      }
      if (!stale) return;
      // Once the budget is spent, only a reconnect can request another read.
      if (used.current >= RETRY_DELAYS_MS.length && !owed.current) return;
      const delay =
        RETRY_DELAYS_MS[Math.min(used.current, RETRY_DELAYS_MS.length - 1)]!;
      const wait = last.current + delay - performance.now();
      timer = setTimeout(
        () => {
          if (last.current + delay <= performance.now()) {
            if (used.current < RETRY_DELAYS_MS.length) used.current += 1;
            ask();
          }
          resume();
        },
        Math.max(0, Math.ceil(wait)),
      );
    };

    const stopOnline = subscribeOnline((value) => {
      online = value;
      // The offline worker may have answered with the saved timetable, which
      // has no prices. Read again on the return.
      if (value) {
        owed.current = true;
      }
      resume();
    });
    const stopVisible = subscribeVisible(resume);
    const appSubscription = AppState.addEventListener("change", (state) => {
      foreground = state === "active";
      resume();
    });
    resume();
    return () => {
      pause();
      stopOnline();
      stopVisible();
      appSubscription.remove();
    };
  }, [input, stale, ask, focused]);

  return ask;
}
