# ADR-0036. Photos under an open licence

- **Decision register:** D-34
- **Status:** approved — owner, 2027-01-01 (the owner's yes in chat, quoted by the agent on the PR that adds this entry)
- **Date:** 2027-01-01
- **Deciders:** owner
- **Phase gate:** 09/10
- **Reversal cost:** low
- **Related:** [decision register, D-34](../../planning/decisions.md); [ADR-0012](ADR-0012-d11-licensing.md); [ADR-0032](ADR-0032-d30-small-launch-cotiju-app.md); [launch runbook](../runbooks/launch.md)

## Context

D-30 (d) asks for new photos, each with its author's written permission. No such photo is ready for the launch. Wikimedia Commons has photos of two of the beaches under open licences that already allow this use. The owner plans to add better photos later.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Launch without photos until new ones have permission | Keeps D-30 as it is | The beaches show only a drawing | None |
| Allow openly licensed photos, with credit | Real photos at launch; the licence already gives permission | Some are years old; the licence's terms have to be followed | The licence on each photo's source page |

## Decision

(a) The launch guide may also show a photo that is not new, without asking its author, when its source page shows an open licence that allows this use: CC0, public domain, CC BY or CC BY-SA. Licences with NC or ND are left out.

(b) The site shows the author, the licence with its version, and a link to the source page. When the picture itself was changed, such as made smaller, the licence line says so. No person in it can be recognized.

(c) In the spreadsheet, "Permission on" then holds the day the licence was checked at the source, and Notes names the source. All other photos still need their author's written permission.

## Evidence

On 2027-01-01 the Wikimedia Commons API gave these licences and authors:

- [Vai quem quer - panoramio (1).jpg](https://commons.wikimedia.org/wiki/File:Vai_quem_quer_-_panoramio_(1).jpg): CC BY 3.0, Marcelo CASTRO
- [Prai do vai-quem-quer, Ilha de Cotijuba.jpg](https://commons.wikimedia.org/wiki/File:Prai_do_vai-quem-quer,_Ilha_de_Cotijuba.jpg): CC BY 4.0, Lorennbgs
- [Praia da Saudade-Ilha de Cotijuba.jpg](https://commons.wikimedia.org/wiki/File:Praia_da_Saudade-Ilha_de_Cotijuba.jpg): CC BY-SA 4.0, Jesushapinessedson

## Consequences

This amends D-11 and D-30, as the register says. An old photo can show a beach that has changed since. No automatic check compares a licence with its source page; whoever adds the photo does.
