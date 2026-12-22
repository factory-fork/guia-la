// Synthetic API payloads for stories and tests (08-3b). Every name is made
// up and marked synthetic; the shapes are the contracts' own types, so a
// contract change breaks these at typecheck.
import type { BoatData, BoatProvenanceData } from "@guia-la/contracts";

const provenance = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/synthetic-timetable",
  checked_at: "2026-11-01T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const leg = {
  route_from: "Synthetic Pier A",
  route_to: "Synthetic Pier B",
  operator: "Synthetic River Line",
};

/** Sunday 09:00 in Belem: the next boats are today and tomorrow. */
export const nextToday: BoatProvenanceData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-06",
  departures: [
    {
      ...leg,
      ...provenance,
      schedule_id: "fx-boat-002",
      departs_at: "2026-12-06T17:00:00.000Z",
      local_date: "2026-12-06",
      local_time: "14:00",
      day: "today",
    },
    {
      ...leg,
      ...provenance,
      schedule_id: "fx-boat-001",
      departs_at: "2026-12-07T10:30:00.000Z",
      local_date: "2026-12-07",
      local_time: "07:30",
      day: "tomorrow",
    },
    {
      ...leg,
      ...provenance,
      schedule_id: "fx-boat-001",
      departs_at: "2026-12-08T10:30:00.000Z",
      local_date: "2026-12-08",
      local_time: "07:30",
      day: "later",
    },
  ],
  next_service_date: null,
};

/** After the last boat of the day: the first one listed is tomorrow's. */
export const nextTomorrow: BoatProvenanceData = {
  ...nextToday,
  departures: nextToday.departures.slice(1),
};

/** No boat in the listing horizon, but a later day has service. */
export const nextLaterService: BoatProvenanceData = {
  ...nextToday,
  departures: [],
  next_service_date: "2027-01-05",
};

/** Nothing scheduled at all. */
export const nextNone: BoatProvenanceData = {
  ...nextToday,
  departures: [],
  next_service_date: null,
};

export const nextExpired: BoatData = {
  data_available: false,
  reason: "schedule_expired",
  timezone: "America/Belem",
  local_date: "2027-03-01",
  departures: [],
  valid_until: "2026-12-31",
};

export const nextInvalid: BoatData = {
  data_available: false,
  reason: "schedule_invalid",
  timezone: "America/Belem",
  local_date: "2026-12-06",
  departures: [],
  valid_until: null,
};
