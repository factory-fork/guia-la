import { z } from "zod";
import { isBlank } from "@guia-la/core";
import { driverPaymentsSchema } from "./local-service";

const centavos = z.int().positive();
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
