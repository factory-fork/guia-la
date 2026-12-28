import { z } from "zod";

// Stub (issue #228): the names the tests import. Nothing is accepted until the
// weather contract is written.
export const weatherParamsSchema = z.strictObject({});
export const weatherQuerySchema = z.strictObject({});
export const weatherDataSchema = z.never();
export const weatherResponseSchema = z.never();
