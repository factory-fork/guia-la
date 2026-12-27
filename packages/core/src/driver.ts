import type { Weekday } from "./schedule";

/** What a driver drives: a motorcycle, or one that pulls a covered cart. */
export const VEHICLES = ["moto", "motorrete"] as const;
export type Vehicle = (typeof VEHICLES)[number];

export const PAYMENTS = ["cash", "pix", "card"] as const;
export type Payment = (typeof PAYMENTS)[number];

/**
 * What a moto-taxi driver told us about their work (D-31). Everything but the
 * vehicle is theirs to leave out, and null or empty when they did.
 */
export interface DriverDetails {
  vehicle: Vehicle;
  /** The published phone number is on WhatsApp. */
  whatsapp: boolean;
  hours: { days: Weekday[]; from: string; until: string } | null;
  /** Where the driver goes, by the names people use there. */
  area: string | null;
  /** The lowest fare, in the destination's money. */
  price_from: number | null;
  payments: Payment[];
}
