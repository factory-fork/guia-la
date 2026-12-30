# Local test engines: browser and Android

## Purpose

Unit tests never draw a pixel. Two engines show a change the way a visitor
sees it, before a pull request:

- `blood-browser` renders the web export: a screenshot, the visible text, the
  raw HTML, or a script that walks a journey.
- Tinydroid boots Android 11 and the real APK.

[AGENTS.md](../../AGENTS.md) makes them mandatory on every machine that can
run them. This runbook installs and runs both and records what a run proves.
The commands were run on 2026-12-30 on Linux x86-64. The web runs used guia.la
`80a7ce93`. The Android runs used an APK built on 2026-12-29 at `35739233`,
an older commit, because a build could not be spared on that day;
[section 5](#5-check-the-android-build) says what that means. Every output the
text quotes is in
[docs/evidence/2026-12/test-engines/runs.txt](../evidence/2026-12/test-engines/runs.txt),
as it was captured.

## What a run proves

A run is a pre-check and evidence. Quote what the engine returned in the pull
request: the text lines, the screenshot, the logcat excerpt.

The gates do not move. Playwright in Chromium is the web gate and the web
evidence of record, for the reasons in [Why the gates stay](#why-the-gates-stay).
The native evidence of record is the Maestro run on the GitHub Actions
emulator. It is weekly or by hand and is not a gate
([budgets.md](../quality/budgets.md)); nobody dispatches it for a pull request.

`blood-browser` is its own engine, not Chrome: it reports a Chrome user agent
that ends in `blood-browser/0.1`. It does not reproduce the offline map's pixels or a service-worker update, so
for an offline, service-worker or pixel-level change, run the Playwright suite
in Chromium as well. Tinydroid is a translation layer over Android 11, not a
phone, and it taps only debuggable builds. A run proves that the change renders
and behaves on the machine it ran on.

## 1. Can this machine run them?

| Engine | Runs on | Does not run on |
| --- | --- | --- |
| `blood-browser` v0.1.12 | Linux x86-64 with AVX2 and glibc 2.28 or newer; Linux arm64 with the Armv8.2 dot-product instructions; macOS on Apple silicon; Windows x64 with AVX2 (upstream calls its native Windows CLI experimental and points to WSL or Docker) | Intel Macs; processors without AVX2. Containers are fine when the processor has AVX2 |
| Tinydroid v0.11.4 | A real computer running Linux x86-64 with glibc 2.35 or newer (Ubuntu 22.04, Debian 12, Fedora 36) or Windows x64 (Windows 10 1803 or newer) | A VM, WSL, a container such as Docker or Wine, or an emulator, where it does not start; macOS |

On Linux, `grep -cw avx2 /proc/cpuinfo` prints a number of 1 or more when the
processor has AVX2, and `ldd --version` prints the glibc version.

The fallback is per engine. A cloud session or a CI runner, which is a VM or
a container, can run `blood-browser` and cannot run Tinydroid. When an engine
cannot run, or the APK cannot be built, write `not run — <why>` in the pull
request and use what the machine has: for web, the Playwright suite in
Chromium; for Android, the Android Studio emulator if there is one, otherwise
`not run`.

## 2. Install blood-browser

The pin is v0.1.12. From the repository root, one command installs both
engines where this machine can run them, at the pins in this runbook:

    scripts/install-test-engines.sh

`--dry-run` prints the plan and `--prefix DIR` installs elsewhere. It
downloads over HTTPS only, checks each file against a SHA-256 written into the
script, and refuses an engine this machine cannot run, with the reason.

The three ways below are what it does, for when you want to see or choose each
step. A `SHA256SUMS` from the same release as the binary proves the download is
intact, not that the publisher was not compromised; for that, the first way is
the best of the three, because npm shows a provenance attestation for the
package (SLSA, built by GitHub Actions).

Without installing anything, through npm (Node 20 or newer). The package has
no install scripts and brings one platform binary as an optional dependency:

    npx -y @context-dot-dev/blood-browser@0.1.12 version

    blood-browser 0.1.12

Use `npx -y @context-dot-dev/blood-browser@0.1.12 <command>` wherever this
runbook writes `blood-browser <command>`. On 2026-12-30 a call took 13 s
twice and 72 s once; the first of them included the download.

To put the program on `PATH`, upstream's installer. It downloads `SHA256SUMS`
and the binary over HTTPS, checks the hash and installs nothing on a mismatch,
copies the program to `~/.local/bin/blood-browser`, appends a `PATH` line to
`~/.zshrc` or `~/.bashrc` when that directory is not on `PATH` yet, and turns
on a daily update prompt in interactive terminals:

    mkdir -p /tmp/opencode
    curl -fsSL -o /tmp/opencode/install.sh https://github.com/context-dot-dev/blood-browser/releases/download/v0.1.12/install.sh
    sh /tmp/opencode/install.sh --version v0.1.12

Read the script first if you want to see each of those steps. With
`--prefix <dir>` it installs under that directory and touches no shell file;
that is how it was verified here.

By hand, with the same check:

    mkdir -p ~/.local/bin /tmp/opencode
    cd /tmp/opencode
    curl -fsSL -O https://github.com/context-dot-dev/blood-browser/releases/download/v0.1.12/blood-browser-linux-x64.gz
    curl -fsSL -O https://github.com/context-dot-dev/blood-browser/releases/download/v0.1.12/SHA256SUMS
    grep ' blood-browser-linux-x64.gz$' SHA256SUMS | sha256sum -c -
    gunzip -c blood-browser-linux-x64.gz > ~/.local/bin/blood-browser
    chmod 755 ~/.local/bin/blood-browser

Agents turn the update prompt off, so a run never waits on a question. That
check is the only traffic upstream documents; whether the engine sends
anything else was not established here:

    export BLOOD_BROWSER_NO_UPDATE_NOTIFIER=1

Then check the host:

    blood-browser version
    blood-browser doctor

To upgrade, change the version in every command above. A new version is a new
engine: repeat the suite comparison in
[Why the gates stay](#why-the-gates-stay) before you move the pin.

## 3. Check the web build

Build the export and serve it with the server the E2E gate uses
(`playwright.e2e.config.ts`). Leave the server running in its own terminal and
stop it with Ctrl-C:

    pnpm export:web
    node tools/story-server/story-server.mjs --root apps/app/dist --port 6107 --host 127.0.0.1

Port 6107 is the gate's. Use another one, such as 6199, when a gate run may
start at the same time.

Take a look. 390x844 is the gate's viewport:

    blood-browser screenshot http://127.0.0.1:6107/pt-BR/places --viewport 390x844 -o /tmp/opencode/places.png
    blood-browser text http://127.0.0.1:6107/pt-BR/places

`text` prints what is on screen, one string per line, ready to quote:

    Lugares em Cotijuba
    PT
    Lista
    Mapa
    Favoritos
    Todos
    Praia
    Restaurante
    Hospedagem
    Trilha
    Cultura
    Atração
    Serviço útil
    10 lugares
    Praia da Ponta Norte
    Praia

For the HTML a crawler gets, before any script runs, add `--no-js` to the
`html` command; `markdown --main-only` gives the page as readable text.

Walk a journey with a script, on the same `testID`s as the Playwright specs.
Save this as `/tmp/opencode/journey.js`:

```js
// journey.js: start to home to list, on the E2E suite's testIDs.
const BASE = "http://127.0.0.1:6107";
// evaluate(fn) takes no second argument: put the value into the source.
const ev = (fn, arg) =>
  page.evaluate(`(${fn.toString()})(${JSON.stringify(arg)})`);
const path = () => ev(() => location.pathname);
const has = (selector) => ev((s) => !!document.querySelector(s), selector);
const count = (selector) =>
  ev((s) => document.querySelectorAll(s).length, selector);
async function until(fn, arg, ms = 10000) {
  const t0 = Date.now();
  while (!(await fn(arg))) {
    if (Date.now() - t0 > ms) throw new Error(`timeout at ${await path()}`);
    await page.wait(100);
  }
}
await page.goto(`${BASE}/`);
await until(has, 'a[href="/en"]');
const locales = 'a[href="/en"], a[href="/pt-BR"], a[href="/es"], a[href="/fr"], a[href="/nl"], a[href="/de"]';
const out = {};
out.start = { path: await path(), localeLinks: await count(locales) };
await page.click('a[href="/en"]');
await until(has, '[data-testid="drawn-map"]');
out.home = {
  path: await path(),
  barToday: await ev(() =>
    document.querySelector('[data-testid="bar-today"]').getAttribute("aria-current")),
};
await page.click('[data-testid="bar-places"]');
await until(has, '[data-testid="places-list"]');
out.list = {
  path: await path(),
  places: await count('[data-testid="places-list"] a[href^="/en/places/"]'),
};
return out;
```

Run it. Scripted runs refuse loopback and private addresses until they are
allowed; without the flag `goto` fails with `net::ERR_BLOCKED_BY_CLIENT`:

    blood-browser run /tmp/opencode/journey.js --allow-private-networks --allow-origin http://127.0.0.1:6107

It prints what the script returned, in 2.4, 2.0 and 2.1 s on three runs:

    {"start":{"path":"/","localeLinks":6},"home":{"path":"/en","barToday":"page"},"list":{"path":"/en/places","places":10}}

What differs from Playwright, each met on v0.1.12:

- `goto` returns with the page loaded. After a client-side navigation the next
  screen is not there yet: in three runs the home page's drawn map was absent
  right after the click, and in one the path was still the old one. Wait for
  the next screen's element before you read it, as `until` does.
- `click` is strict. Ten links match one selector: `Error: click: More than one
  match. Use a unique ref from find.`
- `evaluate(fn)` ignores a second argument: the function saw `undefined` where
  the argument should be. Put the value into the function's source as above,
  or read with `extract`.
- Earlier screens stay in the DOM, hidden, under the current one. A plain
  `querySelector("h1")` returns the first screen's heading; use `tree` for
  what is on screen, or filter for on-screen elements.
- The page object has `goto`, `click`, `fill`, `press`, `hover`, `select`,
  `scroll`, `wait`, `evaluate`, `extract`, `html`, `markdown`, `links`,
  `tree`, `screenshot`, `cookies`, `elements`, `find`, `forms`, `search`,
  `structured_data`, `tabs`, `upload` and `check`.

A script catches a broken hook; a look catches broken visuals. Do both. With
the `places-list` testID renamed in the built bundle, the script above stopped
with `Error: timeout at /en/places` (exit 2, 12.5 s), while `blood-browser
text` on the same build printed its 54 normal lines.

An existing Playwright script can attach instead: `blood-browser serve --cdp`
listens on `127.0.0.1:9222`, and with the repo's Playwright 1.65.1
`chromium.connectOverCDP("http://127.0.0.1:9222")` connects (new context,
page and locators all worked). That Playwright's test runner has no option to
do the same, so this is for hand-written scripts. Never open port 9222 beyond
loopback.

blood-browser has had no security audit, by its authors' account. Point it at
the local export and at first-party pages only, never at a page you do not
trust on a machine that holds secrets.

## 4. Install Tinydroid

The pin is v0.11.4, the version run here. Version 0.11.5 was released on
2026-12-29 and was not run. The bundle carries the Android 11 image and a
`storage/` folder; nothing else is downloaded. `adb` comes from the Android
SDK. These steps were run on 2026-12-29; on 2026-12-30 only the checksum of
the unpacked release was checked again. The script from section 2 installs
Tinydroid too on Linux x86-64 (`scripts/install-test-engines.sh --only
tinydroid`). By hand:

    mkdir -p ~/Dev/Tools_Apps/tinydroid-v0.11.4
    cd ~/Dev/Tools_Apps/tinydroid-v0.11.4
    curl -fsSL -O https://github.com/zhinea/tinydroid/releases/download/v0.11.4/tinydroid-v0.11.4-linux-x86_64.tar.xz
    curl -fsSL -O https://github.com/zhinea/tinydroid/releases/download/v0.11.4/SHA256SUMS
    grep ' tinydroid-v0.11.4-linux-x86_64.tar.xz$' SHA256SUMS | sha256sum -c -
    tar -xJf tinydroid-v0.11.4-linux-x86_64.tar.xz
    ln -sfn ~/Dev/Tools_Apps/tinydroid-v0.11.4/tinydroid-linux-x86_64 ~/Dev/Tools_Apps/tinydroid
    ~/Dev/Tools_Apps/tinydroid/tinydroid --help

The check must print `tinydroid-v0.11.4-linux-x86_64.tar.xz: OK` (or the word
for it in your locale) before you unpack. On Windows, the same release has
`tinydroid-v0.11.4.exe`; upstream says the program is not signed and Windows
Defender may flag it.

## 5. Check the Android build

Build the APK for arm64 only, since Tinydroid translates arm64 and nothing
else. Build it from your worktree's head and quote that commit in the pull
request. An older APK shows an older app: the one run here was built at
`35739233` and lists 7 places without the favorites chip, where the web export
at `80a7ce93` lists 10 with it. If you cannot build, write
`not run — <why>`; do not run an older APK as if it were the change's build.
Run from the repository root:

    export ANDROID_HOME=~/Android/Sdk ANDROID_SDK_ROOT=~/Android/Sdk
    pnpm compose --profile flagship
    cd apps/app
    APP_ENV=preview APP_VARIANT=flagship pnpm exec expo prebuild --platform android --no-install --clean
    cd android
    APP_ENV=preview APP_VARIANT=flagship ./gradlew assembleRelease \
      -PreactNativeArchitectures=arm64-v8a \
      -Pandroid.enableMinifyInReleaseBuilds=false \
      -Dorg.gradle.jvmargs="-Xmx1536m -XX:MaxMetaspaceSize=512m" \
      --max-workers=2 --no-daemon

`ANDROID_HOME` and `ANDROID_SDK_ROOT` are both required and must be equal.
`APP_ENV=preview` gives the package `la.guia.app.preview`, the id the Maestro
flow uses; never use the production environment for a local check. Release
minification is on by default and needed more memory than this laptop has (its
R8 step killed the Gradle JVM), so it is off and the heap is capped.
The result is `apps/app/android/app/build/outputs/apk/release/app-release.apk`.
This recipe is the one recorded on 2026-12-29. It was not rebuilt for this
runbook, because under 4 GB of memory were free.

Start Tinydroid with the APK, from the repository root, in its own terminal:

    ~/Dev/Tools_Apps/tinydroid/tinydroid --no-stats --net --adb --serve 18080 --app "$PWD/apps/app/android/app/build/outputs/apk/release/app-release.apk"

`--app` installs the APK for this run. `--net` lets the app reach the network,
which is off by default on Linux. `--adb` lets adb in on `localhost:5555`.
`--serve 18080` shows the screen at `http://localhost:18080`, because Linux
has no window in this version, and it is what keeps Tinydroid running:
started with neither `--serve` nor `--script`, it takes one capture, writes it
to `/tmp/shot.png` and exits. `--no-stats` sends no statistics.

Only one Tinydroid runs per computer. A second start exits with code 3 and
prints "Tinydroid is already running on this computer. A computer can only run
one." Check with `pgrep -fa tinydroid` first. When another agent's instance is
running, wait for it or take turns; do not stop it.

In a second terminal, define four helpers. Every adb call is bounded, because
adb calls hang when Tinydroid has stopped, and always names the device:

    ADB=~/Android/Sdk/platform-tools/adb
    tdadb() { timeout 20 "$ADB" -s localhost:5555 "$@"; }
    tdraw() { tdadb exec-out screencap > "$1"; }
    tdsame() {
      local width
      width=$(od -An -tu4 -N4 "$1" | tr -d ' ')
      cmp -s -i $((16 + width * 4 * 100)) "$1" "$2"
    }
    tdsettled() {
      local before=${2:-} prev now i
      prev=$(mktemp); now=$(mktemp)
      for i in $(seq 1 15); do
        tdraw "$now"
        if tdsame "$prev" "$now" && { [ -z "$before" ] || ! tdsame "$before" "$now"; }; then
          tdadb exec-out screencap -p > "$1"
          return 0
        fi
        cat "$now" > "$prev"
        sleep 2
      done
      echo "tdsettled: no new screen settled in 30 s" >&2
      return 1
    }

`tdraw` takes the raw pixels; `tdsame` compares two captures below the status
bar, whose clock and memory figure change on a still screen (a raw capture
starts with 16 bytes, then 4 bytes per pixel); `tdsettled` writes a PNG once
two captures 2 s apart match and, when given a second file, differ from it,
and fails with a message after 30 s.

Connect adb and wait for Android 11. `-s localhost:5555` only selects a
device that is already connected, so the connect comes first:

    for i in $(seq 1 40); do
      timeout 20 "$ADB" connect localhost:5555 2>/dev/null | grep -q connected && break
      sleep 0.5
    done
    for i in $(seq 1 40); do
      [ "$(tdadb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
      sleep 0.5
    done
    tdadb shell getprop sys.boot_completed

The last line prints `1`. An `error:` line instead means Tinydroid's adb is
not answering: check that Tinydroid is still running.

Reset the app and start it. A release build takes no taps, so the deep link is
the only way to navigate it. Send a link only after the first screen is drawn:
one that arrives during the splash is dropped. Wait for the screen to settle
before you capture it: it draws in stages, the first frame with its card still
a dark placeholder.

    tdadb shell pm clear la.guia.app.preview
    tdadb shell am start -n la.guia.app.preview/.MainActivity
    for i in $(seq 1 30); do
      tdadb exec-out screencap -p > /tmp/opencode/guia-launch.png
      [ "$(stat -c %s /tmp/opencode/guia-launch.png)" -gt 20000 ] && break
      sleep 2
    done
    [ "$(stat -c %s /tmp/opencode/guia-launch.png)" -gt 20000 ] || echo "still the splash after 60 s" >&2
    tdsettled /tmp/opencode/guia-launch.png || echo "the first screen did not settle" >&2

    tdraw /tmp/opencode/guia-before.raw
    tdadb shell am start -a android.intent.action.VIEW -d 'guiala://pt-BR/places' la.guia.app.preview
    tdsettled /tmp/opencode/guia-places.png /tmp/opencode/guia-before.raw

The splash is one flat colour and compresses to about 13 KB; a drawn screen to
about 60 KB or more. `pm clear` brings back the language picker, since
Tinydroid keeps the app's data between runs. On 2026-12-30 Android was up 0.4
to 0.9 s after the start in three runs; the first screen was up in 6.6 to 6.8 s
on an idle machine and was still the splash at 10 s on a loaded one; the places
list settled 7 to 13 s after its link. Look at every capture before you quote
it.

A wrong route is visible the same way: `guiala://pt-BR/places/no-such-place`
settled on the app's own 404 screen in 5 s. A link that changes nothing makes
`tdsettled` fail after 30 s instead of returning the old screen.

Check that nothing crashed, then stop:

    tdadb logcat -d | grep -E 'ReactNativeJS|FATAL|AndroidRuntime'
    timeout 20 "$ADB" disconnect localhost:5555

Then Ctrl-C the Tinydroid terminal. On 2026-12-30 the runs above gave the
screenshots the text describes, no `FATAL` or `AndroidRuntime` line, and
Tinydroid at 30 to 46 MB of RSS with the app open over five runs.

Limits, from the run and from upstream's documentation:

- Taps, text and view dumps are refused on an app that is not debuggable:
  `input: la.guia.app.preview is not debuggable. Tinydroid automates only apps
  under development.` The release APK is not debuggable, so the Maestro flow
  cannot run here. The headless `--script` option does not start the app
  either: its capture showed the launcher with the guia.la icon.
- It is Android 11 (API 30). The CI emulator is API 34.
- No Google Play services, camera, microphone, location, sensors, Bluetooth,
  NFC, USB or telephone, and no debugger.
- One app at a time, and nothing goes on in the background.
- Native code must be arm64-v8a.
- The app reaches this computer as `10.0.2.2`, as on the official emulator.

## Why the gates stay

The owner asked on 2026-12-30 whether these engines could replace the gates.
This is what the runs said, one run per engine. Their output and screenshots
are in [docs/evidence/2026-12/test-engines/](../evidence/2026-12/test-engines/).

| Question | The run | Answer |
| --- | --- | --- |
| Can `blood-browser` replace the Playwright suite? | The E2E suite is 11 spec files and 1,621 lines that use the runner: assertions, retries, reports, traces, screenshot baselines. `blood-browser` has no test runner. | No. |
| Can it be the engine under the same suite? | The default E2E run (7 spec files, 28 tests) with its browser path pointed at an empty directory so no Chromium could launch, attached over CDP: 26 of 28 passed in 3.2 min. Chromium headless shell 159: 28 of 28 in 2.7 min. The two misses: `offline.spec.ts`, where one pixel of the saved offline map read 200, 225, 237 instead of the water colour 91, 166, 200, so the saved map was not shown to draw (cause unknown); and `old-app-copy.spec.ts`, where a saved copy never picked up the new site, the service-worker update flow. | Not as a gate. |
| Is it close enough for a pre-check? | `/pt-BR/places` and `/pt-BR` at 390x844 differ from Chromium's render on 3.15% and 2.54% of pixels. The suite's own "start to home to list to detail and back" test took 7.3 s on blood-browser and 4.2 s on Chromium; the runbook's shorter script took 2.0 to 2.4 s. | Yes. |
| Can Tinydroid replace the CI emulator? | It does not start in a VM or a container, and GitHub runners are VMs. It refuses the taps and view dumps the Maestro flow needs on the release APK. | No. |
| Is it good for a local check? | Android up 0.4 to 0.9 s after the start in three runs, 30 to 46 MB of RSS with the app open over five, the app rendered, deep links worked once the first screen was up, a wrong route showed the app's 404, no crash line. | Yes, within its limits. |

The misses are not a surprise at upstream's own account of its engine:
"Many pages still differ from Chrome in layout or detail"
([SUPPORT.md](https://github.com/context-dot-dev/blood-browser/blob/main/docs/SUPPORT.md)).

To repeat the suite comparison after an upgrade: start
`blood-browser serve --cdp`, point `PLAYWRIGHT_BROWSERS_PATH` at an empty
directory so no Chromium can be launched, and run the suite with a
`NODE_OPTIONS --require` preload that replaces `chromium.launch` on each
`playwright-core` copy under `node_modules/.pnpm` with a call to
`this.connectOverCDP("http://127.0.0.1:9222")`. The runner in Playwright
1.65.1 has no option for this, and its `PW_TEST_CONNECT_WS_ENDPOINT` speaks
the Playwright-server protocol, not CDP. The preload lives outside the repo.

## Licenses

`blood-browser` is MIT.

Tinydroid is under the PolyForm Noncommercial License 1.0.0, with the notice
"Tinydroid is free for noncommercial use. Business use needs a paid license".
Its README adds that it is free for personal use and for developers who work
alone, also for apps that they sell, and that companies need a paid license.
The owner stated on 2026-12-30 that guia.la is one developer's project, so the
free terms apply. If that changes, the license is approval-list item 5
(spending). Tinydroid also ships H.264, H.265 and AAC decoders, and upstream
leaves patent licences to whoever distributes or sells it; nothing here
redistributes it.
