import { useCallback, useSyncExternalStore } from "react";
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
} from "@guia-la/contracts";
import { useApiRead, type ApiReadReader } from "./use-api-read";
import { usePriceRecovery } from "./use-price-recovery";

type Boats = BoatData | BoatProvenanceData | BoatRouteData;

// Keep the timetable available during a failed refresh, without authorizing
// an old price for another sailing or another day.
function withoutPrices<T extends Boats>(data: T): T {
  if (!data.data_available) return data;
  if ("departures" in data) {
    return { ...data, departures: data.departures.map(withoutQuote) };
  }
  return {
    ...data,
    schedules: data.schedules.map((schedule) => {
      const copy = { ...schedule };
      delete copy.fares;
      return copy;
    }),
    days: data.days.map((day) => ({
      ...day,
      departures: day.departures.map(withoutQuote),
    })),
  };
}

function withoutQuote<T extends { fareCentavos?: number; fareInfo?: unknown }>(
  departure: T,
) {
  const copy = { ...departure };
  delete copy.fareCentavos;
  delete copy.fareInfo;
  return copy;
}

export function useBoatRead<T extends Boats & { fareDeadline?: number }>(
  input: string,
  read: ApiReadReader<T> | null,
) {
  const result = useApiRead(input, read);
  const { state } = result;
  const deadline =
    state.status === "loaded" ? state.data.fareDeadline : undefined;
  // Subscribe to the deadline, not every clock tick. React also checks the
  // boolean snapshot before committing a render delayed past the deadline.
  // Prices go at the deadline whether or not the page may read again.
  const subscribe = useCallback(
    (notify: () => void) => {
      // Zero is a saved timetable: it never had a price to take away.
      if (deadline === undefined || deadline === 0) return () => {};
      let timer: ReturnType<typeof setTimeout>;
      const check = () => {
        const remaining = deadline - performance.now();
        if (remaining > 0) {
          timer = setTimeout(check, Math.ceil(remaining));
          return;
        }
        notify();
      };
      check();
      return () => clearTimeout(timer);
    },
    [deadline],
  );
  const stale = useSyncExternalStore(
    subscribe,
    () => deadline !== undefined && deadline <= performance.now(),
    () => false,
  );
  const refresh = usePriceRecovery(
    input,
    stale,
    stale && deadline !== 0,
    result.refresh,
  );
  if (state.status === "loaded" && stale) {
    return {
      ...result,
      refresh,
      state: { ...state, data: withoutPrices(state.data) },
    };
  }
  return { ...result, refresh };
}
