import { errorEnvelopeSchema } from "@guia-la/contracts";
import { seedRows } from "@guia-la/db/test-support";
import { describe, expect, it } from "vitest";

import { EDITORS, FIXED_NOW, world } from "../seed.test-helper";
import {
  adminPatch,
  auditRows,
  bodyOf,
  contentState,
  draftWith,
  UUID,
} from "./places.test-helper";

const ID = UUID.a.draft;

async function publishedPlace() {
  const w = await world();
  await seedRows(w.stand, w.a, "places", [
    draftWith(ID, { status: "published", createdBy: "role-a-admin" }),
  ]);
  return w;
}

describe("published-place PATCH eligibility", () => {
  it("rejects future provenance with 422 and leaves the place and audit unchanged", async () => {
    const w = await publishedPlace();
    const before = await contentState(w);
    const response = await adminPatch(w, "cotijuba", ID, EDITORS.a, {
      version: 1,
      checked_at: new Date(FIXED_NOW.getTime() + 1000).toISOString(),
    });
    const body: unknown = await response.json();

    expect.soft(response.status).toBe(422);
    expect.soft(errorEnvelopeSchema.safeParse(body)).toMatchObject({
      success: true,
      data: { error: { code: "unprocessable" } },
    });
    expect(await contentState(w)).toEqual(before);
  });

  it("lets a same-destination editor patch a published place created by someone else", async () => {
    const w = await publishedPlace();
    const response = await adminPatch(w, "cotijuba", ID, EDITORS.a, {
      version: 1,
      lat: 5,
    });

    expect(response.status).toBe(200);
    expect((await bodyOf(response)).data).toMatchObject({
      id: ID,
      status: "published",
      version: 2,
      lat: 5,
    });
    expect(await auditRows(w)).toMatchObject([
      { entity_id: ID, action: "update", actor_role: "editor" },
    ]);
  });
});
