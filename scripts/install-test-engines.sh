#!/usr/bin/env bash
# Install the local test engines that AGENTS.md names ("Test engines: browser
# and Android") at the versions this repository pins.
# docs/runbooks/local-test-engines.md says what each engine proves and how to
# run it.
#
# Usage: scripts/install-test-engines.sh [--only blood-browser|tinydroid]
#                                          [--prefix DIR] [--dry-run]
#   --only NAME   install one engine (default: both)
#   --prefix DIR  blood-browser goes to DIR/bin and Tinydroid to DIR
#                 (default: ~/.local and ~/Dev/Tools_Apps)
#   --dry-run     print the plan: download nothing, write nothing, start nothing
#
# Each download travels over HTTPS only and is checked against a SHA-256 that
# is written below before anything is installed. Nothing is piped into a
# shell, no shell start-up file is edited, and neither engine is started.
# `adb` is not installed here: it comes from the Android SDK.
#
# Exit: 0  every requested engine is ready
#       2  a usage error
#       3  a requested engine does not run on this machine (the others are
#          still installed)
#       1  a download, a check or an install step failed
#
# To move a pin, put the new version here and the new SHA-256 values from the
# release's SHA256SUMS, change the version in the runbook, and run the tests
# beside this script. Linux x86-64 is the only machine that gets both engines.
# A Mac on Apple silicon gets blood-browser. For anything else, section 1 of
# the runbook says what to do.
set -euo pipefail
export LC_ALL=C

BLOOD_BROWSER_VERSION=0.1.12
# From the v0.1.12 release's SHA256SUMS:
BLOOD_BROWSER_LINUX_X64_SHA256=8671c280575f8b568869f02c2dc51c84338bcbe4a8cd6ff359641ea9d3a6fd2c
BLOOD_BROWSER_MACOS_ARM64_SHA256=e8fdd3185fa9eb95e19add2e6353cba49a078b5eebcf002f58f352f638d185bd
TINYDROID_VERSION=0.11.4
# From the v0.11.4 release's SHA256SUMS:
TINYDROID_LINUX_X64_SHA256=728fbaa6ff1b8fdf5a82bddf26ec57c9b6358e8214aa1d19075c7893212dd1b7

BLOOD_BROWSER_RELEASES=https://github.com/context-dot-dev/blood-browser/releases/download
TINYDROID_RELEASES=https://github.com/zhinea/tinydroid/releases/download

usage() {
  cat <<'EOF'
usage: scripts/install-test-engines.sh [--only blood-browser|tinydroid] [--prefix DIR] [--dry-run]
  --only NAME   install one engine (default: both)
  --prefix DIR  blood-browser goes to DIR/bin and Tinydroid to DIR
                (default: ~/.local and ~/Dev/Tools_Apps)
  --dry-run     print the plan: download nothing, write nothing, start nothing
EOF
}

usage_error() {
  echo "install-test-engines: $*" >&2
  usage >&2
  exit 2
}

die() {
  echo "install-test-engines: $*" >&2
  exit 1
}

only=""
prefix=""
dry_run=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --only)
      [ "$#" -ge 2 ] || usage_error "--only needs blood-browser or tinydroid"
      only=$2
      shift
      ;;
    --prefix)
      [ "$#" -ge 2 ] || usage_error "--prefix needs a directory"
      prefix=$2
      shift
      ;;
    --dry-run) dry_run=true ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) usage_error "unknown option: $1" ;;
  esac
  shift
done
case "${only:-all}" in
  all | blood-browser | tinydroid) ;;
  *) usage_error "--only takes blood-browser or tinydroid, not '$only'" ;;
esac
case "$prefix" in
  "") ;;
  /*) ;;
  *) prefix=$PWD/$prefix ;;
esac
bb_prefix=${prefix:-"$HOME/.local"}
td_prefix=${prefix:-"$HOME/Dev/Tools_Apps"}

# Prints the plan in a dry run, runs the command otherwise.
run() {
  if $dry_run; then
    printf '   would run:'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    die "$1 is needed and was not found"
  fi
}

# HAVE MIN: succeeds when version HAVE is MIN or newer.
at_least() {
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]
}

glibc_version() {
  ldd --version 2>/dev/null | head -n 1 | grep -oE '[0-9]+\.[0-9]+$' || true
}

# DIR FILE EXPECTED: succeeds when FILE in DIR has the expected SHA-256.
check_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$1" && printf '%s  %s\n' "$3" "$2" | sha256sum -c - >/dev/null 2>&1)
  else
    (cd "$1" && printf '%s  %s\n' "$3" "$2" | shasum -a 256 -c - >/dev/null 2>&1)
  fi
}

# fetch URL DEST: HTTPS only, into DEST.
fetch() {
  curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 900 \
    -o "$2" "$1"
}

# Downloads land in a directory of their own, removed when this script ends.
work_dirs=()
cleanup() {
  for d in ${work_dirs[@]+"${work_dirs[@]}"}; do
    rm -rf -- "$d"
  done
}
trap cleanup EXIT

bb_asset=""
bb_sha=""
bb_why=""
plan_blood_browser() {
  case "$(uname -s) $(uname -m)" in
    "Linux x86_64")
      bb_asset=blood-browser-linux-x64.gz
      bb_sha=$BLOOD_BROWSER_LINUX_X64_SHA256
      if ! grep -qw avx2 /proc/cpuinfo; then
        bb_why="the processor has no AVX2"
        return 1
      fi
      local have
      have=$(glibc_version)
      if [ -z "$have" ] || ! at_least "$have" 2.28; then
        bb_why="glibc 2.28 or newer is needed, this machine has ${have:-none}"
        return 1
      fi
      ;;
    "Darwin arm64")
      bb_asset=blood-browser-macos-arm64.gz
      bb_sha=$BLOOD_BROWSER_MACOS_ARM64_SHA256
      ;;
    *)
      bb_why="no release for $(uname -s) $(uname -m)"
      return 1
      ;;
  esac
}

install_blood_browser() {
  local url="$BLOOD_BROWSER_RELEASES/v$BLOOD_BROWSER_VERSION/$bb_asset"
  local dest="$bb_prefix/bin/blood-browser"
  if [ -x "$dest" ] &&
    [ "$("$dest" version 2>/dev/null || true)" = "blood-browser $BLOOD_BROWSER_VERSION" ]; then
    echo "blood-browser $BLOOD_BROWSER_VERSION: already installed at $dest"
    return 0
  fi
  echo "blood-browser $BLOOD_BROWSER_VERSION: from $url"
  need curl
  if $dry_run; then
    echo "   would check: SHA-256 $bb_sha"
    run fetch "$url" "<download>/$bb_asset"
    run mkdir -p "$bb_prefix/bin"
    printf '   would run: gunzip -c <download>/%s > %s\n' "$bb_asset" "$dest"
    run chmod 755 "$dest"
    echo "   would run: $dest version   # must print: blood-browser $BLOOD_BROWSER_VERSION"
    return 0
  fi
  local work
  work=$(mktemp -d)
  work_dirs+=("$work")
  fetch "$url" "$work/$bb_asset" || die "download failed: $url"
  check_sha256 "$work" "$bb_asset" "$bb_sha" ||
    die "$bb_asset does not match its SHA-256; nothing was installed"
  mkdir -p "$bb_prefix/bin"
  gunzip -c "$work/$bb_asset" >"$dest.new"
  chmod 755 "$dest.new"
  if [ "$("$dest.new" version 2>/dev/null || true)" != "blood-browser $BLOOD_BROWSER_VERSION" ]; then
    die "$dest.new does not start or prints another version; it was left in place, $dest was not touched"
  fi
  mv -f "$dest.new" "$dest"
  echo "   installed: $dest"
}

td_asset=""
td_why=""
plan_tinydroid() {
  if [ "$(uname -s) $(uname -m)" != "Linux x86_64" ]; then
    td_why="no release for $(uname -s) $(uname -m): Windows has tinydroid.exe, a Mac has nothing"
    return 1
  fi
  td_asset="tinydroid-v$TINYDROID_VERSION-linux-x86_64.tar.xz"
  local have
  have=$(glibc_version)
  if [ -z "$have" ] || ! at_least "$have" 2.35; then
    td_why="glibc 2.35 or newer is needed, this machine has ${have:-none}"
    return 1
  fi
}

install_tinydroid() {
  local url="$TINYDROID_RELEASES/v$TINYDROID_VERSION/$td_asset"
  local into="$td_prefix/tinydroid-v$TINYDROID_VERSION"
  local unpacked="$into/tinydroid-linux-x86_64"
  local link="$td_prefix/tinydroid"
  if [ -x "$unpacked/tinydroid" ]; then
    if [ ! -L "$link" ] || [ "$(readlink "$link")" != "$unpacked" ]; then
      run ln -sfn "$unpacked" "$link"
    fi
    echo "Tinydroid $TINYDROID_VERSION: already unpacked; $link/tinydroid is the program"
    return 0
  fi
  echo "Tinydroid $TINYDROID_VERSION: from $url"
  need curl
  need xz
  if $dry_run; then
    echo "   would check: SHA-256 $TINYDROID_LINUX_X64_SHA256"
    run fetch "$url" "<download>/$td_asset"
    run mkdir -p "$into"
    run tar -xJf "<download>/$td_asset" -C "$into"
    run ln -sfn "$unpacked" "$link"
    return 0
  fi
  local work
  work=$(mktemp -d)
  work_dirs+=("$work")
  fetch "$url" "$work/$td_asset" || die "download failed: $url"
  check_sha256 "$work" "$td_asset" "$TINYDROID_LINUX_X64_SHA256" ||
    die "$td_asset does not match its SHA-256; nothing was installed"
  mkdir -p "$into"
  tar -xJf "$work/$td_asset" -C "$into"
  [ -x "$unpacked/tinydroid" ] ||
    die "the archive did not unpack to $unpacked; it was left as it is"
  ln -sfn "$unpacked" "$link"
  echo "   installed: $link/tinydroid, from $td_prefix/tinydroid-v$TINYDROID_VERSION"
}

refused=0
refuse() {
  echo "$1: not installed, $2" >&2
  echo "   docs/runbooks/local-test-engines.md, section 1, says what to do instead" >&2
  refused=1
}

want_bb=false
want_td=false
case "${only:-all}" in
  all) want_bb=true; want_td=true ;;
  blood-browser) want_bb=true ;;
  tinydroid) want_td=true ;;
esac

if $want_bb; then
  if plan_blood_browser; then
    install_blood_browser
  else
    refuse "blood-browser" "$bb_why"
  fi
fi
if $want_td; then
  if plan_tinydroid; then
    install_tinydroid
  else
    refuse "Tinydroid" "$td_why"
  fi
fi
if [ "$refused" -ne 0 ]; then
  exit 3
fi
