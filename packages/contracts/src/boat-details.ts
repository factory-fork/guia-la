import { z } from "zod";
import { isBlank } from "@guia-la/core";
import { driverPaymentsSchema } from "./local-service";

// Keep the spacing between representable reais below one cent after
// conversion for Intl.NumberFormat (at 2^46 reais the spacing is 1/64).
const centavos = z
  .int()
  .positive()
  .max(2 ** 46 * 100 - 1);
const rates = z
  .strictObject({
    weekday: centavos.optional(),
    saturday: centavos.optional(),
    sunday: centavos.optional(),
    holiday: centavos.optional(),
  })
  .refine(
    (r) => Object.values(r).some((v) => v !== undefined),
    "supply at least one fare",
  );
export const faresSchema = z
  .strictObject({
    rates,
    source: z
      .string()
      .trim()
      .refine((v) => !isBlank(v)),
    checkedAt: z.iso.date(),
    validUntil: z.iso.date(),
    // An explicit assertion of completeness for ordinary-day quotes.
    holidayCoverage: z
      .strictObject({ from: z.iso.date(), until: z.iso.date() })
      .refine((range) => range.from <= range.until, "reversed holiday coverage")
      .optional(),
    holidayDates: z.array(z.iso.date()).max(400).optional(),
  })
  .refine((f) => f.validUntil >= f.checkedAt, "fare expires before check");

export const tripShape = {
  kind: z.enum(["regular", "fast"]).optional(),
  crossingMinutes: z.int().positive().optional(),
};
export const departureDetailsShape = {
  ...tripShape,
  fareCentavos: centavos.optional(),
};
export const boatDetailsSchema = z.strictObject({
  ...tripShape,
  payments: driverPaymentsSchema.optional(),
  fares: faresSchema.optional(),
});
