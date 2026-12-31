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
an older commit, because a build could not be spared that day;
[section 5](#5-check-the-android-build) says what that means. The runs behind
the numbers here are in
[docs/evidence/2026-12/test-engines/runs.txt](../evidence/2026-12/test-engines/runs.txt),
as they were captured, and so is every upstream line this text relies on.

## What a run proves

A run is a pre-check and evidence. Quote what the engine returned in the pull
request: the text lines, the screenshot, the logcat excerpt.

The gates do not move. Playwright in Chromium is the web gate and the web
evidence of record, for the reasons in [Why the gates stay](#why-the-gates-stay).
The native evidence of record is the Maestro run on the GitHub Actions
emulator. It is weekly or by hand and is not a gate
([budgets.md](../quality/budgets.md)); nobody dispatches it for a pull request.

`blood-browser` is its own engine, not Chrome: it reports a Chrome user agent
that ends in `blood-browser/0.1`. It does not reproduce the offline map's
pixels or a service-worker update, so for an offline, service-worker or
pixel-level change, run the Playwright suite in Chromium as well. Tinydroid is
a translation layer over Android 11, not a phone, and it taps only debuggable
builds. A run proves that the change renders and behaves on the machine it ran
on.

## 1. Can this machine run them?

| Engine | Runs on | Does not run on |
| --- | --- | --- |
| `blood-browser` v0.1.12 | Linux x86-64 with AVX2, or Linux arm64 with the Armv8.2 dot-product instructions, each with glibc 2.28 or newer; macOS 15 or later on Apple silicon. Windows x64 with AVX2 too, but upstream calls its native Windows CLI experimental and points to WSL or Docker for the full one | Intel Macs and macOS 14 or older; processors without those instructions; containers are fine when the processor has them |
| Tinydroid v0.11.4 | A real computer running Linux x86-64 with glibc 2.35 or newer (Ubuntu 22.04, Debian 12, Fedora 36) or Windows x64 (Windows 10 1803 or newer) | A VM, WSL, a container such as Docker or Wine, or an emulator, where it does not start; macOS |

On Linux, `grep -cw avx2 /proc/cpuinfo` prints a number of 1 or more when the
processor has AVX2, `ldd --version` prints the glibc version, and
`systemd-detect-virt` prints `none` on a real computer and a name anywhere
else.

The fallback is per engine. A cloud session or a CI runner, which is a VM or
a container, can run `blood-browser` and cannot run Tinydroid. The installer
below refuses an engine that cannot run and says why. When an engine cannot
run, or the APK cannot be built, write `not run — <why>` in the pull request
and use what the machine has: for web, the Playwright suite in Chromium; for
Android, the Android Studio emulator if there is one, otherwise `not run`.

## 2. Install

The pin is v0.1.12 for blood-browser and v0.11.4 for Tinydroid. From the
repository root, one command
installs each engine this machine can run, at those pins, and refuses the
others with the reason (exit 3):

    scripts/install-test-engines.sh

`--dry-run` prints the plan and writes nothing; `--prefix DIR` installs
elsewhere. It downloads over HTTPS only, checks each file against a SHA-256
written into the script before anything is unpacked, pipes nothing into a
shell, edits no shell start-up file, and runs no program that was already on
the machine. It puts blood-browser in `~/.local/bin` and says so when that
directory is not on `PATH`, and Tinydroid in `~/Dev/Tools_Apps`.

Two other ways to get blood-browser, for when you cannot or do not want to
run the script. Each is one command, or one script that stops at the first
failure. Never paste commands into a terminal line by line: a terminal keeps
going after a failed check.

Through npm, with nothing to install (Node 20 or newer). The package has no
install scripts, brings one platform binary as an optional dependency, and npm
shows a provenance attestation for it (SLSA, built by GitHub Actions):

    npx -y @context-dot-dev/blood-browser@0.1.12 version

    blood-browser 0.1.12

Use `npx -y @context-dot-dev/blood-browser@0.1.12 <command>` wherever this
runbook writes `blood-browser <command>`. On 2026-12-30 a call took 72 s.

Upstream's installer, checked against a hash written here before it runs. It
copies the program to `~/.local/bin/blood-browser`, appends a `PATH` line to
`~/.zshrc` or `~/.bashrc` when that directory is not on `PATH` yet, and adds
an update step that asks before updating in interactive terminals. The
repository's script installs no such step. Save, then run with `bash`:

    # /tmp/opencode/install-upstream.sh
    set -euo pipefail
    work=$(mktemp -d)
    curl -fsSL --proto '=https' --proto-redir '=https' -o "$work/install.sh" \
      https://github.com/context-dot-dev/blood-browser/releases/download/v0.1.12/install.sh
    echo "44997e28bcc0ea0d454de4284e1269fbe03601a0f2a66f0854ff5443e793b635  install.sh" | (cd "$work" && sha256sum -c -)
    sh "$work/install.sh" --version v0.1.12
    "$HOME/.local/bin/blood-browser" version

That hash is the `install.sh` line of the v0.1.12 release's `SHA256SUMS`,
written out here so the check does not depend on a second download. The last
line names the new file by its full path on purpose: an older blood-browser
earlier on `PATH` keeps answering to the bare name (one printed 0.1.1 here). Read the
script before you run it if you want to see each step. The engine itself asks
nothing on a terminal: `blood-browser version` prints the version and exits.
Whether it sends anything over the network beyond the pages it is opened to
was not established here.

Then check the host:

    blood-browser version
    blood-browser doctor

To move a pin: put the new version and the new SHA-256 values from the
release's `SHA256SUMS` into `scripts/install-test-engines.sh`, change the
version here and in AGENTS.md, and run the tests beside the script. A new
version is a new engine: repeat the suite comparison in
[Why the gates stay](#why-the-gates-stay) before you move the pin.

## 3. Check the web build

Build the export and serve it with the server the E2E gate uses
(`playwright.e2e.config.ts`). Leave the server running in its own terminal and
stop it with Ctrl-C:

    mkdir -p /tmp/opencode
    pnpm export:web
    node tools/story-server/story-server.mjs --root apps/app/dist --port 6107 --host 127.0.0.1

Port 6107 is the gate's. Use another one, such as 6199, when a gate run may
start at the same time, and change `BASE` in the script below to match.

Take a look. 390x844 is the gate's viewport:

    blood-browser screenshot http://127.0.0.1:6107/pt-BR/places --viewport 390x844 -o /tmp/opencode/places.png
    blood-browser text http://127.0.0.1:6107/pt-BR/places

`text` prints what is on screen, one string per line, ready to quote. Its
first lines on `/pt-BR/places`:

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
- Earlier screens stay in the DOM, hidden, under the current one. After the
  clicks of that journey the page holds three `h1` elements, "Choose your
  language" and "Cotijuba" off screen and "Places in Cotijuba" on screen. A
  plain `querySelector("h1")` returns the first of them; use `tree` for what
  is on screen, or filter for on-screen elements.
- The page object has `check`, `click`, `cookies`, `elements`, `evaluate`,
  `extract`, `fill`, `find`, `forms`, `goto`, `hover`, `html`, `links`,
  `markdown`, `press`, `screenshot`, `scroll`, `search`, `select`,
  `structured_data`, `tabs`, `tree`, `upload`, `wait`.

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

## 4. Tinydroid by hand

The pin is v0.11.4, the version run here. Version 0.11.5 was released on
2026-12-29 and was not run. The bundle carries the Android 11 image and a
`storage/` folder; nothing else is downloaded. `adb` comes from the Android
SDK.

The script from section 2 installs Tinydroid on a real Linux x86-64 computer
(`scripts/install-test-engines.sh --only tinydroid`). By hand, one script,
which stops at the first failure and never unpacks over an installation that
is there already. The check prints `…tar.xz: OK` (or the word for it in your
locale) before anything is unpacked. These steps were run in this form on
2026-12-31. Save, then run with `bash`:

    # /tmp/opencode/install-tinydroid.sh
    set -euo pipefail
    version=0.11.4
    tools=~/Dev/Tools_Apps
    into=$tools/tinydroid-v$version
    if [ -e "$into" ]; then
      echo "$into is there already: move it away, then run again" >&2
      exit 1
    fi
    work=$(mktemp -d)
    cd "$work"
    curl -fsSL --proto '=https' --proto-redir '=https' -O \
      "https://github.com/zhinea/tinydroid/releases/download/v$version/tinydroid-v$version-linux-x86_64.tar.xz"
    echo "728fbaa6ff1b8fdf5a82bddf26ec57c9b6358e8214aa1d19075c7893212dd1b7  tinydroid-v$version-linux-x86_64.tar.xz" | sha256sum -c -
    mkdir -p "$tools"
    unpack=$(mktemp -d "$tools/.tinydroid-unpack.XXXXXX")
    tar -xJf "tinydroid-v$version-linux-x86_64.tar.xz" -C "$unpack"
    mkdir "$into"
    mv "$unpack/tinydroid-linux-x86_64" "$into/"
    rmdir "$unpack"
    ln -sfn "$into/tinydroid-linux-x86_64" "$tools/tinydroid"
    "$tools/tinydroid/tinydroid" --help

That hash is the tarball's line in the v0.11.4 release's `SHA256SUMS`. On
Windows, the same release has `tinydroid-v0.11.4.exe`; upstream says the
program is not signed and Windows Defender may flag it.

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
one." with the number of the running process. `pgrep tinydroid` will not find
that process: once Tinydroid has opened an app, it is called `exe` with the
command line `/proc/self/exe --open …`. Follow the executable links instead:

    ls -l /proc/[0-9]*/exe 2>/dev/null | grep -c tinydroid

When another agent's instance is running, wait for it or take turns; do not
stop it.

Then run the check. It resets the app, waits for its first screen, follows one
deep link, reads the log once, and stops at the first thing that goes wrong,
saying what. Started with no Tinydroid, it stops after 20.8 s with "no
Tinydroid answers on localhost:5555". Save as `/tmp/opencode/android-check.sh`:

```bash
#!/usr/bin/env bash
# android-check.sh: Tinydroid, the first screen, and one deep link.
# Usage: bash /tmp/opencode/android-check.sh [deep-link]
# Stops at the first thing that goes wrong, and says what.
set -euo pipefail

ADB=~/Android/Sdk/platform-tools/adb
OUT=/tmp/opencode
PKG=la.guia.app.preview
LINK=${1:-guiala://pt-BR/places}
mkdir -p "$OUT"

fail() {
  echo "android-check: $*" >&2
  exit 1
}

# Every adb call is bounded and names the device. After Tinydroid stops, a
# call fails at once and leaves an empty capture, which must never read as a
# result.
tdadb() { timeout 20 "$ADB" -s localhost:5555 "$@"; }
prop() { tdadb shell getprop "$1" 2>/dev/null | tr -d '\r'; }
alive() { tdadb shell getprop ro.hardware >/dev/null 2>&1; }

# A raw capture has the length its header says: 16 bytes, then width x
# height x 4. An empty, short or non-pixel file is not a capture.
raw_ok() {
  local size dim
  size=$(stat -c %s "$1" 2>/dev/null) || return 1
  [ "$size" -gt 16 ] || return 1
  dim=($(od -An -tu4 -N8 "$1"))
  [ "$size" -eq $((16 + dim[0] * dim[1] * 4)) ]
}

# The raw pixels; true only for a complete capture.
tdraw() {
  tdadb exec-out screencap >"$1" 2>/dev/null || return 1
  raw_ok "$1"
}

# Same picture below the status bar, whose clock and memory figure move.
# Empty or short captures are never the same as anything.
tdsame() {
  local width
  [ -s "$1" ] && [ -s "$2" ] || return 1
  width=$(od -An -tu4 -N4 "$1" | tr -d ' ')
  cmp -s -i $((16 + width * 4 * 100)) "$1" "$2"
}

# $1: the PNG to write. $2: a raw capture the screen must differ from.
# True once two captures 2 s apart match. Stops the check when Tinydroid
# stops answering or no screen settles.
tdsettled() {
  local before=${2:-} prev now i
  prev=$(mktemp)
  now=$(mktemp)
  for i in $(seq 1 15); do
    tdraw "$now" || {
      rm -f "$prev" "$now"
      fail "no capture from Tinydroid: it has stopped, or its adb stopped answering"
    }
    if tdsame "$prev" "$now" && { [ -z "$before" ] || ! tdsame "$before" "$now"; }; then
      if tdadb exec-out screencap -p >"$1" 2>/dev/null && [ -s "$1" ]; then
        rm -f "$prev" "$now"
        return 0
      fi
      rm -f "$prev" "$now"
      fail "the PNG capture failed"
    fi
    cat "$now" >"$prev"
    sleep 2
  done
  rm -f "$prev" "$now"
  fail "no new screen settled after 15 captures"
}

# 1. This run's Tinydroid, with Android 11 up.
for i in $(seq 1 40); do
  timeout 20 "$ADB" connect localhost:5555 2>/dev/null | grep -q connected && break
  sleep 0.5
done
[ "$(prop ro.product.model)" = "Tinydroid" ] ||
  fail "no Tinydroid answers on localhost:5555: start it with --adb first"
for i in $(seq 1 40); do
  [ "$(prop sys.boot_completed)" = "1" ] && break
  sleep 0.5
done
[ "$(prop sys.boot_completed)" = "1" ] || fail "Android 11 did not come up in Tinydroid"

# The app's own crashes in the log so far, from Java and from native code.
# Android uses the AndroidRuntime tag for ordinary starts too, so the tag alone
# is not a crash. An adb failure stops the check: it is not zero crashes.
crashes() {
  tdadb logcat -d >"$OUT/guia-logcat.txt" || fail "logcat failed"
  grep -cE "Process: $PKG, PID|>>> $PKG <<<" "$OUT/guia-logcat.txt" || true
}
crashed_before=$(crashes)

# 2. A fresh app, started.
tdadb shell pm clear "$PKG" >/dev/null || fail "pm clear failed"
tdadb shell am start -n "$PKG/.MainActivity" >/dev/null || fail "am start failed"

# 3. The first screen, once it is drawn and still. The splash is one flat
#    colour and compresses to about 13 KB; a drawn screen to about 60 KB.
for i in $(seq 1 30); do
  alive || fail "Tinydroid stopped while the first screen was awaited"
  tdadb exec-out screencap -p >"$OUT/guia-launch.png" 2>/dev/null || true
  [ "$(stat -c %s "$OUT/guia-launch.png")" -gt 20000 ] && break
  sleep 2
done
[ "$(stat -c %s "$OUT/guia-launch.png")" -gt 20000 ] ||
  fail "the first screen did not appear after 30 captures: still the splash, or Tinydroid stopped"
tdsettled "$OUT/guia-launch.png"

# 4. One deep link, once that screen is still. Sent before the first screen is
#    drawn, a link is dropped.
tdraw "$OUT/guia-before.raw" || fail "no capture before the link"
tdadb shell am start -a android.intent.action.VIEW -d "$LINK" "$PKG" >/dev/null 2>&1 ||
  fail "the deep link could not be sent: $LINK"
tdsettled "$OUT/guia-screen.png" "$OUT/guia-before.raw"

# 5. Crashes since the start of this check.
crashed_after=$(crashes)
[ "$crashed_after" -eq "$crashed_before" ] ||
  fail "the app crashed during this check: see $OUT/guia-logcat.txt"
echo "crashes of $PKG during this check: 0"
grep -E 'ReactNativeJS' "$OUT/guia-logcat.txt" | tail -n 5 || true
echo "screens: $OUT/guia-launch.png, $OUT/guia-screen.png"

rm -f "$OUT/guia-before.raw"
timeout 20 "$ADB" disconnect localhost:5555 >/dev/null
```

Run it, with another deep link as its argument if you want another screen:

    bash /tmp/opencode/android-check.sh
    bash /tmp/opencode/android-check.sh 'guiala://pt-BR/places/no-such-place'

What it does, and why each step is there:

- Every adb call is bounded and names the device. After Tinydroid stops, an
  adb call fails at once and leaves an empty capture (2026-12-30); a failed
  call must never read as "nothing to report", so the check stops instead.
- It connects adb before anything else. `-s localhost:5555` only selects a
  device that is already connected.
- Before it resets the app it checks that the device calls itself Tinydroid
  (`ro.product.model`): `pm clear` erases the app's data, and that must not
  happen to another device that happens to be on port 5555.
- A capture counts only when it has the length its own header says, so a
  failed capture is never compared, and two failed captures are never "the
  same screen". Run with Tinydroid stopped midway on 2026-12-30, the check
  ended with "no capture from Tinydroid" and wrote no screen.
- `tdsettled` writes a screen once two captures 2 s apart match below the
  status bar, whose clock and memory figure move on a still screen, and
  differ from what was there before the link. A raw capture starts with 16
  bytes, then 4 bytes per pixel.
- A deep link is sent only after the first screen is drawn: one that arrives
  during the splash is dropped. And a screen draws in stages: the first frame
  of the places list showed its card as a dark placeholder.
- The log is read into a file first. An adb failure there stops the check; it
  does not print as zero crashes. The check fails when the app has crashed more
  often at the end than at the start. The lines it counts were tried on written
  samples only: this Tinydroid run had no crash to catch.

On 2026-12-30: Android was up 0.4 to 0.9 s after the start in three runs; the
first screen was up in 6.6 to 6.8 s on an idle machine and was still the splash
at 10 s on a loaded one; the places list settled 7 to 13 s after its link. The
loops count captures, not seconds: each adb call may take up to 20 s.
Look at every capture before you quote it. The check leaves
`/tmp/opencode/guia-launch.png` and `/tmp/opencode/guia-screen.png`.

A wrong route is visible the same way: `guiala://pt-BR/places/no-such-place`
settled on the app's own 404 screen in 5 s. A link that changes nothing makes
the check stop with "no new screen settled after 15 captures" instead of
returning the old screen.

Stop Tinydroid with Ctrl-C in its terminal when you are done.

Limits, from the run and from upstream's documentation:

- Taps, text and view dumps are refused on an app that is not debuggable:
  `input: la.guia.app.preview is not debuggable. Tinydroid automates only apps
  under development.` The release APK is not debuggable, so the Maestro flow
  cannot run here. The headless `--script` option does not start the app
  either: its capture showed the launcher with the guia.la icon.
- It is Android 11 (API 30). The CI emulator is API 34.
- No camera, microphone, location, sensors, Bluetooth, NFC, USB or telephone,
  and no debugger.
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

The misses are no surprise at upstream's own account of its engine: "Many
pages still differ from Chrome in layout or detail" (`docs/SUPPORT.md`).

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
(spending). Tinydroid's usage guide also notes that it ships H.264, H.265 and
AAC decoders and leaves patent licences to whoever distributes or sells it;
nothing here redistributes it.
