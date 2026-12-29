import { useEffect, useState } from "react";
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
} from "@guia-la/contracts";
import { useApiRead, type ApiReadReader } from "./use-api-read";
import { useMoreBoats } from "./use-more-boats";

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
  const { state, refresh } = result;
  const deadline =
    state.status === "loaded" ? state.data.fareDeadline : undefined;
  const [expired, setExpired] = useState<number>();
  useEffect(() => {
    if (deadline === undefined) return;
    const remaining = deadline - performance.now();
    // A very slow or already expired answer must not cause a tight loop.
    const timer = setTimeout(
      () => {
        setExpired(deadline);
        refresh();
      },
      deadline === 0 ? 15_000 : Math.max(0, remaining),
    );
    return () => clearTimeout(timer);
  }, [deadline, refresh]);
  const stale =
    deadline !== undefined && (deadline === expired || deadline === 0);
  useMoreBoats(stale, refresh);
  if (state.status === "loaded" && stale) {
    return { ...result, state: { ...state, data: withoutPrices(state.data) } };
  }
  return result;
}
