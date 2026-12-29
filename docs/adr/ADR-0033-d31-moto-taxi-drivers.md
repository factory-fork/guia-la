# ADR-0033. Moto-taxi drivers in the guide

- **Decision register:** D-31
- **Status:** approved — owner, 2026-12-27 (the recorded approval is the owner's comment on PR #235 naming head 2634691)
- **Date:** 2026-12-27
- **Deciders:** owner
- **Phase gate:** 09/10
- **Reversal cost:** low
- **Related:** [decision register, D-31](../../planning/decisions.md); [ADR-0032](ADR-0032-d30-small-launch-cotiju-app.md); [approval list](../security/APPROVAL-LIST.md)

## Context

The launch content file and its screens describe moto-taxi stands. The owner corrected this on 2026-12-27: moto-taxis and motorretes on Cotijuba are individuals. Listing a person publishes personal data. The approval list already asks for a consent record and a takedown path before a driver's contact is published, D-30 leaves a person's phone number out, and the privacy page promises consent for phone numbers only.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Keep stands, with no person named | No personal data | Doesn't match how it works on the island | None |
| List drivers with a name and phone, consent for the phone only | Little change | The name is personal data too, and nothing records an agreement to it | None |
| List drivers, each after a written agreement | Leaves a record | More than drivers need, since being listed helps them; slows the launch | None |
| List drivers, each after a simple yes | Matches the island and is quick to do | Only the day of the yes is on record | None |

## Decision

(a) The guide lists moto-taxi and motorrete drivers one by one, as people. They are not stands: a driver has no fixed position, no pin on the map and no page as a place.

(b) Someone from the guide asks each driver first. A simple yes is enough, spoken or by message; nothing has to be in writing.

(c) Visitors see the driver's name, vehicle, phone number and whether it has WhatsApp. They also see days and hours, where the driver goes, a starting price and how to pay, when the driver gives them.

(d) The private content file notes the day the driver said yes, and nothing more about the consent than the [approval list](../security/APPROVAL-LIST.md) asks for.

(e) A driver who wants a change or wants to leave only has to ask. The entry changes with the next content update, and going back to an earlier version must not bring it online again.

(f) The privacy page says that a person's name and phone number are published only if they agreed.

This covers a driver's phone number, which D-30 leaves out. It doesn't cover any other person's contact details, photos of recognizable people, use in advertising, or going live, which still needs the owner.

## Evidence

The owner said on 2026-12-27 that being listed is in the drivers' own interest and that simple consent is enough. The content file (`packages/contracts/src/checked-content.ts`) still describes stands: each entry needs a position and becomes a place. A lawyer has not read this record or the privacy text.

## Consequences

The content file, the API and the moto-taxi screen have to change before a driver can be listed: no position, no place and the new fields. Until then, no driver goes into a content file. Later, drivers create an account and add themselves; that needs its own decision, because v1 has no visitor accounts (D-13b).
