import { useEffect } from "react";

/** Long enough that a timetable with nothing left isn't asked all the time. */
const ASK_AGAIN_MS = 120_000;

/**
 * Ask for boats again for as long as a page has none to show, behind what it
 * shows now: `refresh` keeps the page as it is until an answer comes.
 */
export function useMoreBoats(ranOut: boolean, refresh: () => void): void {
  useEffect(() => {
    if (!ranOut) return;
    const timer = setInterval(refresh, ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [ranOut, refresh]);
}
