# ADR-0033. Moto-taxi drivers in the guide

- **Decision register:** D-31
- **Status:** proposed
- **Date:** 2026-12-27
- **Deciders:** owner
- **Phase gate:** 09/10
- **Reversal cost:** low; a copy someone made outside the guide can't be called back
- **Related:** [decision register, D-31](../../planning/decisions.md); [ADR-0032](ADR-0032-d30-small-launch-cotiju-app.md); [approval list](../security/APPROVAL-LIST.md)

## Context

The launch content file and its screens describe moto-taxi stands. The owner corrected this on 2026-12-27: moto-taxis and motorretes on Cotijuba are individuals. Listing a person publishes personal data. The approval list already asks for a consent record and a takedown path before a driver's contact is published, D-30 leaves a person's phone number out, and the privacy page promises consent for phone numbers only.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Keep stands, with no person named | No personal data | Doesn't match how it works on the island | None |
| List drivers with a name and phone, consent for the phone only | Little change | The name is personal data too, and nothing records an agreement to it | None |
| List drivers, each with a written agreement to everything shown | Matches the island; one rule for all that visitors see | The owner has to ask each driver and keep the record | None |

## Decision

(a) The guide lists moto-taxi and motorrete drivers one by one, as people. They are not stands: a driver has no fixed position, no pin on the map and no page as a place.

(b) A driver is listed only after agreeing in writing. Visitors see the name as the driver wants it shown, the vehicle, the phone number and whether it has WhatsApp. If the driver gives them, visitors also see days and hours, where the driver goes, a starting price and how to pay. Nothing else about the driver is collected or shown.

(c) The agreement covers everything shown, the name included, on the website, in the apps and in the copy saved on a visitor's phone. Its date, the role that recorded it and what was agreed stay with the private content file and are never public. A test site that anyone can open needs the same agreement.

(d) A driver can ask for a change or take the agreement back at any time. The entry then leaves the live site with the next content update, and the test site too. A phone that saved it can show it until it downloads the new version, which a slow connection can delay. Going back to an earlier version must not bring it online again.

(e) Drivers' details stay out of this repository, its issues and its pull requests.

(f) The privacy page says that a person's name and phone number are published only if they agreed, and what a saved copy does after a change.

This covers a driver's phone number, which D-30 leaves out. It doesn't cover any other person's contact details, photos of recognizable people, use in advertising, or loading real entries and going live, which still need the owner each time.

## Evidence

None yet. The content file (`packages/contracts/src/checked-content.ts`) still describes stands: each entry needs a position, becomes a place, and records consent only for a phone. The offline copy keeps the moto-taxi list (`tools/offline/sw.js`). A lawyer has not read this record, the privacy text or the permission message.

## Consequences

The content file, the API and the moto-taxi screen have to change before a driver can be listed: no position, no place, the new fields, and consent for the name. Until then, no driver goes into a content file. The owner asks each driver, keeps the written agreements and removes an entry when a driver asks.
