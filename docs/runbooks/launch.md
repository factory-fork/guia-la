# Putting cotiju.app online

Only the owner runs these commands, because they change the owner's Cloudflare account (approval list items 1, 6 and 11). For QA, an agent may also run `launch:test` with the made-up content, within the limits of the staging exception in the [approval list](../security/APPROVAL-LIST.md#standing-exceptions) (D-33). Each command says what it will change and does nothing until you type `yes`. Everything stays on Cloudflare's free plan.

## Before the first time

You need Node 24 and pnpm (see the [README](../../README.md)) and a clone of `main`:

    pnpm install --frozen-lockfile
    pnpm launch:login

The second command binds this clone to your named `cf` profile (default `luandro`, override with `LAUNCH_PROFILE=<name>`; put it in front of every `launch:*` command, because they use `luandro` when it isn't set). `cf` 1.4.0 is pinned by `pnpm install --frozen-lockfile`, so no global install is needed. If the profile doesn't exist yet, create it with `env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN tools/cf-cli/node_modules/.bin/cf auth create <name>` first. The launch commands strip `CLOUDFLARE_API_TOKEN`, `CF_API_TOKEN` and the legacy key/email variables from their environment; if a token in a `.env` file still overrides the profile, the command stops and tells you so rather than using the wrong account.

## 1. The test site

    pnpm launch:test

It creates two empty databases, `guia-la-test` and `guia-la-live`, fills the first with made-up places, boats and moto-taxis, puts the test site online and checks it. It ends with the address, which looks like `https://guia-la-test.<your name>.workers.dev`. Search engines are told not to list it, but anyone with the address can open it.

You can run it again any time; an agent first checks the limits above. It replaces the test site with the version in your clone.

Open the address on your phone. Then look at **Workers & Pages > guia-la-test > Metrics** in Cloudflare: the free plan allows 10 ms of CPU time per request, and errors named "exceeded CPU" mean that it isn't enough.

### Weather

D-32 is approved (owner, 2026-12-30): Open-Meteo is the weather source, and `weatherActivation` in `tools/launch/activation.ts` is set to `WEATHER_JOB` (`open-meteo`). Every launch shows `Weather: on. The site asks Open-Meteo for the forecast every hour.` and names Open-Meteo before you type `yes`; read it. That setting is only the configuration: nothing is live until you launch, and a site shows no weather until its first hourly run stores a forecast.

When `weatherActivation` is on, the test site and the live site each ask Open-Meteo for the forecast once an hour, at 17 minutes past. Weather appears after the first of those runs, so wait up to an hour after a launch before you look for it. Launching again keeps the forecast that is already stored. `pnpm launch:local` has no schedule, so it never asks and it has no weather.

Launch the test site first (`pnpm launch:test`) and wait for several hourly scheduled runs before launching the live site. The schedule is a cron trigger. Cloudflare's free plan allows 5 per account, and this uses 2, one for each site. You see it in **Workers & Pages > guia-la-test > Settings > Triggers**, under **Cron Triggers**, and its runs under **Trigger Events > View events** on the same page. Each scheduled invocation may use 10 ms of CPU time on the free plan, as a request may. The **Metrics** CPU time panel mixes visits and cron runs: it shows P50/P90/P99 over all invocations, and it cannot be filtered by trigger; only the **Invocations by type** counts are split by trigger. To read the cron's own CPU time, leave the test site unvisited for several hours (overnight is enough). Then read the runs one at a time under **Workers & Pages > guia-la-test > Metrics**: pick a time range that holds only one run (for example from minute 0 to minute 59 of one quiet hour; the run is at minute 17), and confirm that **Invocations by type** shows exactly 1 invocation, from Cron Triggers. With one invocation in the range, P50, P90 and P99 are all that run's own CPU time; read it against the 10 ms limit, not elapsed time, and not just whether the run succeeded. Repeat for several quiet hours. Do not judge from one range over several runs: percentiles over many runs can hide a run that went over. Hold the live site until each of several of the test site's hourly runs, read this way, is within the 10 ms budget; if any of them is over, do not launch the live site. Success alone does not show it fit; "Exceeded CPU limit" means it did not. If every run goes over, the site has no weather once the last forecast is 3 hours old.

A run that got no forecast from Open-Meteo still counts as successful there: the job did its work, kept the last good forecast and noted the reason in the database. A run that could not do its work, because the database failed, counts as failed, like one that used too much CPU. To see that the forecast is fresh, look at the time under the weather on the site. It should be less than about an hour and a half old.

With `weatherActivation` set to `JOBS_OFF`, every launch shows `Weather: off. Nothing asks for a forecast.` and names no job. Its cron list is empty, but `cf` 1.4.0 can't send Cloudflare an empty schedule, so a cron that an earlier launch left stays; the site refuses it, so it still asks for no forecast. A forecast that is already stored stays on the pages until it is three hours old.

**To turn the weather off again:** set `weatherActivation` in `tools/launch/activation.ts` to `JOBS_OFF`, commit that change (the live launch refuses a clone with uncommitted changes), and relaunch each affected site with its usual command: `pnpm launch:test`, and `pnpm launch:live --content <file>` with `--domain cotiju.app` if the domain is connected; a version rollback alone does not remove the cron. Then delete the cron by hand under **Cron Triggers** on each site that had the weather on: a launch can't. This step is required, not tidying up: until the cron is gone, `launch:back` to a version with the weather on starts the hourly requests again.

The weather is the only thing that runs on a schedule. The API also has a job that loads made-up tides, for development on a programmer's own computer. The launch never sets its cron, and a setting on each site (`SCHEDULED_JOBS`) names the one job the site may start: the weather when it is on, and no job when it is off. No launch ever names the tide job. So don't add a cron by hand, and don't change that setting by hand.

## 2. The content file

The live site takes one JSON file with everything a visitor reads. Keep it outside git, for example in `tools/launch/content/launch.json`, which git ignores. It is also the record of where each entry came from and who agreed to it, so keep a backup.

To write that file from the spreadsheet, give a link that anyone can open, or a copy saved as .xlsx. A sheet with drivers' names or phone numbers should not be open to anyone with the link. Download it as .xlsx (File > Download > Microsoft Excel) and give that file instead. Put your spreadsheet's link in the place of this one, and keep the quotes:

    pnpm launch:content 'https://docs.google.com/spreadsheets/d/ID/edit'
    pnpm launch:content planilha.xlsx --out tools/launch/content/launch.json

It writes `tools/launch/content/launch.json` unless you name another file. When another file is there with different content, it keeps that one beside the new one and says so. An `--out` that is a link, or isn't a regular file, stops the command. Only the rows whose Status is `Ready` go in. The command lists each row it left out and why, and what to look at in the rows it used. Read both lists. It loads the photos of the Photos tab too, from the folder `photos` beside the file it writes. The new file holds only what comes from the spreadsheet, so anything you added to the old file by hand that isn't in the spreadsheet yet (photos, tips, translations) isn't in it: copy that over from the file it kept. A row with data but no name is left out, and it is in the list only when its Status is `Ready`.

`25 Dec: 08:00, 10:00` in a boat's `Exceptions` column adds those times to the usual ones, which still run that day; the command says so under "Look at these". To replace the usual times, write both: `25 Dec: no boats; 25 Dec: 08:00, 10:00`.

The spreadsheet isn't the record: the file is. Keep a backup of each file you launch. To read a link, the command needs Google to let anyone with the link see the spreadsheet. If it doesn't, download it as .xlsx (File > Download > Microsoft Excel) and give that file.

```json
{
  "destination": "cotijuba",
  "contact": {
    "name": "Associação de exemplo",
    "email": "guia@example.org"
  },
  "places": [
    {
      "slug": "praia-de-exemplo",
      "category": "beach",
      "location": { "lat": -1.24, "lng": -48.55 },
      "content": {
        "pt-BR": {
          "name": "Praia de exemplo",
          "summary": "Uma frase sobre o lugar.",
          "machineTranslated": false
        }
      },
      "offers": ["food", "drinks", "toilets", "shade", "pix"],
      "howToGetThere": {
        "pt-BR": "Caminhada a partir do trapiche."
      },
      "tips": {
        "pt-BR": "Leve água e protetor solar."
      },
      "photos": [
        {
          "file": "praia-de-exemplo-1.jpg",
          "width": 1600,
          "height": 1200,
          "alt": { "pt-BR": "O que a foto mostra" },
          "credit": "Quem tirou a foto",
          "license": "Direitos reservados",
          "checkedAt": "2026-12-20",
          "permissionOn": "2026-12-19"
        }
      ],
      "source": "Associação de exemplo",
      "sourceUrl": "https://example.org/praias",
      "checkedAt": "2026-12-20",
      "license": "Direitos reservados"
    }
  ],
  "boats": [],
  "services": []
}
```

- `contact` is who answers for the site and gets the mistakes visitors report. The name and address are public, on the privacy page and in the report link of each place. The live site needs one.
- `category` is `beach`, `restaurant`, `stay`, `waterfall`, `trail`, `culture`, `attraction` or `service`. A `service` place is a fixed public or visitor point (such as a health post or the pier), separate from `services` below, which lists individual moto-taxi drivers (D-31).
- `content` needs `pt-BR`. A missing language shows the Portuguese text with a label.
- `offers`, `howToGetThere` and `tips` are optional. Leave out any field you have not checked; the site hides empty sections.
  - `offers` takes unique ids from this fixed list: `food`, `drinks`, `toilets`, `shower`, `shade`, `parking`, `stay`, `wheelchair`, `card`, `pix`. Each id has its name in all six languages.
  - `howToGetThere` and `tips` hold text per language. When either field is used, it needs `pt-BR`; a missing language falls back to Portuguese with the "showing original" label. The spreadsheet fills them in from its "How to get there" and "Tips" columns.
- Visitors see `source`, `license`, `checkedAt` and each photo's `credit`. They don't see `permissionOn`, the day the photo's author agreed in writing. The spreadsheet's "Who confirmed it" column becomes `source`, which visitors see, so write a role or a business there, not a person's name or number.
- Photos go in a folder named `photos` beside the file, at most two for each place. A photo may not still hold camera data, because that can say where it was taken, and may not be heavier than 500 KB, because visitors open it on a weak signal. A launch refuses such a photo; `pnpm launch:content` leaves it out and says why. To make a smaller copy without camera data, open the photo in an image editor and save it again as a JPEG about 1600 pixels wide, leaving out the option that keeps a photo's details. `pnpm launch:content` reads each photo from that folder and copies it there again under a name of its own, such as `praia-de-exemplo-1.jpg`.
- `services` holds the moto-taxi drivers, one entry each. They are people, not stands (D-31), so an entry has no position. It needs `slug`, `name`, `vehicle` (`moto` or `motorrete`), `phone` and `consent`: `consentedAt` (the day of the yes), `recordedBy` (a role, not a name) and `scope`. `whatsapp`, `hours`, `area`, `priceFrom` (in reais) and `payments` (`cash`, `pix`, `card`) are for what the driver told you; leave out the rest. The consent stays in your file: it never goes to the site or its database. If a driver wants to leave, remove the whole entry and launch the live site again, and the test site too if it ever held the entry. Untick "Said yes" for them in the spreadsheet too, or the next conversion puts them back. Look at the new file before a launch. Don't use `launch:back` after that, because an earlier version would bring them back.
- `boats` and `services` can stay empty. Their fields are in `packages/contracts/src/checked-content.ts`, and the command names any field that is wrong.

Before you add someone's text or photo, get their permission in writing (D-11). A photo whose source page shows an open licence (CC0, public domain, CC BY or CC BY-SA) doesn't need it (D-34): fill in the author, `License` and `Page link`, say in `License` when you made the picture smaller, and put the day you checked the licence in `Permission on`. They can send this message, with the parts in brackets filled in:

> Autorizo o guía.la a publicar [o texto / as fotos] que fiz de [lugar] no site, nos aplicativos e na cópia salva no celular do visitante, com o crédito "[nome]". O guía.la pode ajustar o tamanho, corrigir e traduzir. Os direitos continuam sendo meus, e posso pedir a retirada quando quiser.

Keep the message with the content file. If they take the permission back, remove the item and launch the live site again, and the test site too if it ever held the item. Take the text or photo out of the spreadsheet too, or set its row back from `Ready`: otherwise the next conversion puts it back. A photo that `pnpm launch:content` copied into the `photos` folder stays there as a file. The new content file no longer names it, so the site doesn't get it; delete that copy if you want it off the computer too.

Before you add a driver, ask them (D-31), for example: "Posso colocar seu nome e telefone no guia cotiju.app?" A simple yes is enough, spoken or by message. Note the day in the content file. If a driver wants to leave, remove the entry and launch the live site again, and the test site too if it ever held the entry. Untick "Said yes" for them in the spreadsheet too, or the next conversion puts them back. Look at the new file before a launch.

`Direitos reservados` tells visitors that nobody else may reuse the content. An entry from another source shows that source's own terms instead.

Tides aren't in the file. Every launch loads the Brazilian Navy's printed table for Ilha do Mosqueiro (`tools/launch/tides/`), the nearest place that has one, and the site credits it. It covers 2027 only: from January 1, 2028 the site says that tides are out of date, until someone adds the next year's table, as [the notes beside it](../../tools/launch/tides/README.md) say.

Look at the site with your content on your own computer first, at `http://127.0.0.1:8788`:

    pnpm launch:local --content tools/launch/content/launch.json

`pnpm launch:test --content <file>` puts the same on the test site, where anyone with the address can read it.

### Columns to add to the spreadsheet

Every tab works as it is. Give each column a heading of its own. When a heading of a column you add is twice in row 1 of a tab, the command stops and names it. When it is one of the columns the tab already had, the last one is read, and the command says so under "Look at these". When you need more, add a column with exactly the heading below, wherever you like on the tab. An empty cell is skipped. A cell that can't be read is left out with a note under "Look at these", and never guessed. A cell with a spreadsheet error, such as `#N/A`, is different: it keeps its whole row out, in an added column too. So does a formula saved without its result: open the spreadsheet, save it again, or write the value. A date is read from a date cell or from `2026-12-25` typed; other typed digits are not a date. A heading the command doesn't know, such as a mistyped one, is named under "Look at these" when a `Ready` row has something in that column. So is a column with no heading in row 1, by its letter: what is in it is never read.

Places:

| Heading | Example | What the file gets |
| --- | --- | --- |
| `Tips` | `Leve água e protetor solar.` | `tips`. A tip with what could be a phone number (8 digits or more, also split over two lines; dates, `R$` prices, and whole clock times, ranges and lists of them with no other digits next to them on the same line aside), a WhatsApp or Telegram link, or a link with a user name or password is left out. So is a tip, or a "How to get there", that says nothing, such as "-", "N/A" or "TODO" |

Boats:

| Heading | Example | What the file gets |
| --- | --- | --- |
| `Weekday price` | `R$ 14,00` | `fares.rates.weekday`, in centavos (1400) |
| `Saturday price` | `15` | `fares.rates.saturday` |
| `Sunday price` | `14,50` | `fares.rates.sunday` |
| `Holiday price` | `20` | `fares.rates.holiday` |
| `Holidays` | `25 Dec 2026; 1 Jan` | `fares.holidayDates` |
| `All holidays listed` | `1` | `fares.holidayCoverage` |
| `Boat kind` | `rápido` | `kind` (here `fast`) |
| `Crossing minutes` | `45` | `crossingMinutes` |
| `How to pay` | `Dinheiro e Pix` | `payments` |

- Write one amount in each price cell: `R$ 14,00`, `14,00`, `14` or a number such as 14.5. Two amounts, words, zero, less than R$ 1,00 or more than R$ 500 are left out with a note, and the boat stays. The command notes how it read each price it takes, such as `R$ 14,00`: check those. With no price there is no `fares`, and a note says so when "Holidays" or "All holidays listed" is filled. The fares take `source` from "Who confirmed it", `checkedAt` from "Checked on" and `validUntil` from "Valid until".
- Separate the days of `Holidays` with `;`, `,` or a new line. Write each as `25 Dec`, `25 Dec 2026`, `2026-12-25`, or in a date cell. Digits typed as text, such as `46399`, aren't a date. A day without its year takes the year that falls inside the timetable. If one can't be read, they are all left out with a note.
- Tick `All holidays listed` with `1` only when `Holidays` holds every holiday from "Valid from" to "Valid until". The site prices every sailing only with a holiday in `Holidays` and that tick. Until then it shows the price list, with a price only on the days listed as holidays, and the command says so.
- `Boat kind` is `regular` or `fast` (`normal` and `rápido` work too). `Crossing minutes` is a whole number from 1 to 300; more is left out with a note, and the command notes how it read the number it takes. `How to pay` is read as it is for a driver.

Photos:

| Heading | Example | What the file gets |
| --- | --- | --- |
| `File name` | `praia.jpg` | the photo, copied as `praia-de-exemplo-1.jpg` |
| `What it shows` | `A praia vista do trapiche` | `alt` |
| `Author's credit` | `Fotógrafa de exemplo` | `credit` |
| `License` | `CC BY 4.0` | `license` |
| `Page link` | `https://example.org/foto` | `sourceUrl` |

- Put each photo's file in the folder `photos` beside the content file (`tools/launch/content/photos/` unless you name another file) and write only its file name in `File name`. It must be a JPEG, PNG or WebP; its width and height are read from the file.
- "What it shows" and "Author's credit" are needed, and visitors read them. A PNG that holds a date (`tIME`), EXIF or any text other than the name of its software stays out, like other camera data. So does a JPEG with a comment, unless the comment is one short line that only names the software that wrote the file: `pnpm launch:content` leaves it out and a launch refuses it. `License` may stay empty, which means `Direitos reservados`; a `License` that is filled in is published as written, so one with a "?", "a confirmar" or a phone number keeps the photo out. A "?" in "What it shows" or "Author's credit" does the same. A `License`, "Author's credit" or "What it shows" that says nothing, such as "-", "–", "—", "n/a", "N/D", "ND", "TODO", "TBD", "não sei", "não informado", "desconhecido", "unknown", "nenhum", "nenhuma" or "sem licença", counts as not checked and keeps the photo out too. That is for the whole cell: the "ND" in `CC BY-ND 4.0` is part of a licence's name, and that is published. `Page link` may stay empty too; a link that isn't http or https, that opens WhatsApp or Telegram, or that holds a user name or a password, is left out with a note. So is a link with a part named for a phone after its "?" or "#" (`phone`, `tel`, `telefone`, `fone`, `celular`, `cel`, `mobile`, `whatsapp` or `zap`, alone or as a part of a name such as `phoneNumber`, `numero_telefone` or `telefone1`). A link that holds another number, such as a page's own, is kept with a note, because visitors will see it.
- A place shows each photo once: a later row with the same picture, even under another file name, is left out. The file in `photos` must be a file itself, not a link or shortcut to one.
- A photo is copied as `<place slug>-<number>`, with its own ending. The number counts per kind of file, so a JPEG and a PNG of one place are `-1.jpg` and `-1.png`. A place shows two photos at most. The command never replaces or removes a file in that folder, so when you change a photo's file its copy takes the next number.

### Boat details

The spreadsheet fills these in from the boat's extra columns under [Columns to add to the spreadsheet](#columns-to-add-to-the-spreadsheet). The rest of this section is about the file itself.

On each boat you may add `kind` (`regular` or `fast`), `crossingMinutes` (a positive whole number), and `payments` (a list of distinct values from `cash`, `pix`, `card`). Leave out anything unconfirmed.

For a price list add `fares` with its own `source`, `checkedAt`, `validUntil` and `rates`. Write calendar dates as YYYY-MM-DD. Use positive whole centavos, with no currency sign or decimal point. Give only the confirmed keys in `rates` — `weekday` (Monday through Friday), `saturday`, `sunday`, `holiday`. A single key is enough. See the fictitious Saturday example in tools/launch/sample-content.ts.

List confirmed local holidays in `fares.holidayDates`. A listed date uses only the holiday rate. If it is missing, the site gives no price for that sailing.

For ordinary-day quotes, also supply `fares.holidayCoverage` with inclusive `from` and `until` dates. Confirm every holiday in that interval with the source first. Leave coverage out if unsure. An unlisted day is priced only inside that interval and only when at least one holiday falls in it. A missing or empty list leaves the table visible without quoting individual sailings.

The server stops showing the table at midnight in Belém after the last valid day. A later sailing never inherits an expired price.

Migration 0006 (`0006_boat_details.sql`) adds a nullable column to `boat_schedules`. Older files need no edits and the previous release can read the original columns during `launch:back`. Leave the column in place.

To rehearse rollback locally, use a checkout of the previous release with dependencies installed and migrations through `0005_place_details.sql`. From the new checkout run `node --import ./tools/d1-parity/ts-resolve.mjs tools/launch/check-boat-rollback.mjs /path/to/previous-checkout`. This runs the old and new loaders against in-memory SQLite with sample content.

## 3. The live site

    pnpm launch:live --content tools/launch/content/launch.json

It ends with an address like `https://guia-la-live.<your name>.workers.dev`. It refuses made-up content and a clone with uncommitted changes. To change a place or add a photo, edit the file and run the command again.

Read `/pt-BR/privacy` there before you connect the domain. It is your promise to visitors: what the site collects, who delivers it, and that reports are answered and deleted within 6 months. Its words are in the six files under `apps/app/src/i18n/locales/`.

## 4. cotiju.app

This is the step visitors notice: the old site stops showing. Do it after you have tried the live site at its `workers.dev` address.

First, in Cloudflare:

1. Check that `cotiju.app` is listed under your account's domains. The command can only connect a domain that Cloudflare manages.
2. Open its **DNS > Records** and write down every record, or export them. You need them to bring back the old site. Leave the `MX` and `TXT` records alone, because email can depend on them.

Then run the live command again with the domain:

    pnpm launch:live --content tools/launch/content/launch.json --domain cotiju.app

It replaces the DNS record of `cotiju.app` itself. Keep `--domain cotiju.app` in every later run.

Old links keep working: each address of the old app leads to the closest page (`tools/launch/old-app.ts`). A phone that still opens the old app from its saved copy finds the new site's `/sw.js`, which clears that copy, reloads, and saves the new guide.

**To bring back the old site:** in **Workers & Pages > guia-la-live > Settings > Domains & Routes**, remove `cotiju.app`. Then put its DNS record back as you wrote it down. Phones that visited the new site ask the network first, so with a normal signal they show the old one again. On a very weak signal they can still show the saved guide, until the old app's own `/sw.js` reaches them and takes its place.

**Don't publish the old app over it.** In `luandro/cotiju-app`, a push to `main` still sends the old app to `cotiju.app` on Surge (`.github/workflows/deploy-surge.yml`). Once the domain points at Cloudflare that no longer reaches visitors, but turn the workflow off to keep it clear.

## 5. A warning when the site is down

GitHub can check the site twice an hour and email you when it fails. It costs nothing, because this repository is public. Agents can't add workflow files here, so once `cotiju.app` shows the new site, add it yourself from a clone of `main`:

    git switch -c site-check
    cp tools/site-check/site-check.yml .github/workflows/
    git add .github/workflows/site-check.yml
    git commit -m "Check that cotiju.app is up"
    git push -u origin site-check

Open a pull request from that branch and merge it. Then start it once by hand, under **Actions > Site check > Run workflow**, and see that it passes.

- Each check opens the list of places, one place and the API. It fails when one of them still fails after three tries in a minute. The email names your workflow, and its log says what is wrong.
- GitHub emails the person who last changed the schedule in that file, so merge it with your own account. In your GitHub **Settings > Notifications**, under **Actions**, email has to be on. A lasting outage sends an email for each check.
- GitHub can run a check late or skip one when it is busy, and it turns the schedule off after 60 days without any change in the repository. It then has to be turned on again under **Actions**.

You can run the same check any time:

    node tools/site-check/site-check.mjs https://cotiju.app

## Going back

    pnpm launch:back test
    pnpm launch:back live

It brings back the version that was online before, with the places, boats and moto-taxi drivers that it had. The database keeps the added columns so either version can read it while the site switches back. To go forward again, launch again. Cloudflare keeps the earlier data for 7 days on the free plan. After that, the command says that the data didn't go back and asks whether to bring back only the version; launch again with the content file you want. If a Worker secret changed since the earlier version was online, the command stops and names the flag to use (see the table below). If going back stops for any other reason, run the same command again: it carries on from where it stopped.

The hourly cron isn't part of a version, so going back keeps it. A version rollback alone does not remove the cron. A version from before the weather doesn't know that cron: it ignores it as unknown and writes nothing. A version with the weather off refuses it: it asks for no forecast and writes nothing. Setting `weatherActivation` to `JOBS_OFF` and relaunching doesn't take the cron away either, because `cf` 1.4.0 can't send Cloudflare an empty schedule; the site refuses the cron, so it still asks for no forecast. But going back from there to a version with the weather on starts the hourly requests again. So after you turn the weather off and launch, delete the cron under **Cron Triggers** (see [Weather](#weather)) on each site. The data goes back to just before the last launch, so a forecast stored since then goes too: after you launch again, the site can show no weather until the next hourly run.

**After someone took a permission back, don't use `launch:back` on either site:** the version before that update still holds their name, text, photo or phone number, and going back puts it online again. Fix the problem and launch again with the current content file instead.

## If something fails

An agent doing QA uses this table only within the [staging limits](../security/APPROVAL-LIST.md#standing-exceptions). It runs `pnpm launch:test` without options, and checks those limits again before each new run. It never runs `launch:back` or changes anything in the Cloudflare dashboard: to undo its deploy, it runs `pnpm launch:test` from `main`. When a row asks for anything else, or the branch touches a migration, it stops and the owner handles it.

| What you see | What to do |
|---|---|
| "You're not signed in to Cloudflare" | `pnpm launch:login` |
| "more than one Cloudflare account" | Run the line it prints for the right account in front of the command |
| "could not verify" your sign-in or profile | cf couldn't reach Cloudflare. Check your connection and run the command again |
| "overrode the cf profile" | Remove `CLOUDFLARE_API_TOKEN` / `CF_API_TOKEN` from the shell and `.env` files |
| "has a traffic split between versions" | In the Cloudflare dashboard, send all traffic to one version, then run the command again |
| "was last changed outside this command" | Run the same command again with `--replace-settings` to replace settings changed in the dashboard or through the API. Don't run `cf deploy --force` by hand: it skips the data steps |
| "A Worker secret changed since that version was online" | If the older version works with today's secrets, run the same command again with `--with-todays-secrets`. Otherwise launch the version you want. If the message says that the site now has the older data, note the bookmark it names first: running the command again drops work saved since |
| "is online, but:" and a list | The site is up with those problems. `pnpm launch:back` brings back the version before, unless that one holds something withdrawn (see "Going back") |
| "doesn't show version … yet" | Wait a minute and open the address. If it still shows the old version, run the command again |
| "is online with the new content, but the launch didn't finish" | The new version answers visitors, but a later step failed, usually connecting the domain. Read the error under it, then run the same command again to finish it. To return to the version from before, go back first, with `pnpm launch:back live` (or `test`): after another launch, going back only reaches the unfinished version |
| "changed while this command was waiting" | Someone launched, went back or split the traffic while the command waited for your answer. If that happened after the content was loaded or the data went back, the message says which data the site has now and names the bookmark of the other. Otherwise nothing changed. Run it again and read what is online now before you type `yes` |
| "Another version … may be online" | Cloudflare didn't answer, or what is online changed during the launch. The database may have the new content, and the message names the bookmark of the earlier data. Open the site to see which version is online, then run the command again. Keep that bookmark: if the old version is still online, a later `launch:back` doesn't bring the earlier data back |
| "The new version didn't go online" | The site is as it was, unless the message says that the earlier data wasn't put back: then the database has the new content, and the message names the bookmark of the earlier data. New migrations may already be applied either way. Read the error under it, then run the command again |
| "Editors have worked in the database" | The content file no longer holds everything, so the command loads nothing |

## Rehearsed without an account

`tools/launch/cloudflare*.test.ts` run the same commands with the real `cf` CLI against a stand-in for Cloudflare. `tools/launch/launch.test.ts` runs the site and the API together under `wrangler dev`. Neither shows that Cloudflare itself accepts them: the first `pnpm launch:test` does.
