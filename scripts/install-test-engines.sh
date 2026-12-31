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
#   --dry-run     print the plan: download nothing, write nothing, run nothing
#
# Where it installs:
#   blood-browser  Linux x86-64 with AVX2, Linux arm64 with the Armv8.2
#                  dot-product instructions, macOS 15 or later on Apple
#                  silicon; on Linux with glibc 2.28 or newer
#   Tinydroid      a real Linux x86-64 computer with glibc 2.35 or newer:
#                  not in a VM and not in a container, where it does not start
# Anything else is refused with the reason and exit 3. Windows is not installed
# from here: section 1 of the runbook says what to do there.
#
# Each download travels over HTTPS only and is checked against a SHA-256 that
# is written below before anything is unpacked. Nothing is piped into a shell
# and no shell start-up file is edited. A real install starts no browser and
# no device: it runs the blood-browser it just downloaded once, with `version`,
# to confirm it, and never runs a program that was already there. An unpack
# that does not finish is never published. `adb` is not installed here: it
# comes from the Android SDK.
#
# Exit: 0  every requested engine is ready
#       2  a usage error
#       3  a requested engine does not run on this machine (the others are
#          still installed)
#       1  a download, a check or an install step failed
#
# To move a pin, put the new version here and the new SHA-256 values from the
# release's SHA256SUMS, change the version in the runbook and in AGENTS.md,
# and run the tests beside this script. Those tests put stand-ins for uname,
# sw_vers, ldd, systemd-detect-virt and curl first on PATH and point
# PROC_CPUINFO at a fixture; nothing else about this script is overridable.
set -euo pipefail
export LC_ALL=C

BLOOD_BROWSER_VERSION=0.1.12
# From the v0.1.12 release's SHA256SUMS:
BLOOD_BROWSER_LINUX_X64_SHA256=8671c280575f8b568869f02c2dc51c84338bcbe4a8cd6ff359641ea9d3a6fd2c
BLOOD_BROWSER_LINUX_ARM64_SHA256=8280d911ca4b123d770bdae730066028b949377da358ce9e8a40d217397af449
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
  --dry-run     print the plan: download nothing, write nothing, run nothing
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
      [ "$#" -ge 2 ] && [ -n "$2" ] || usage_error "--only needs blood-browser or tinydroid"
      only=$2
      shift
      ;;
    --prefix)
      [ "$#" -ge 2 ] && [ -n "$2" ] || usage_error "--prefix needs a directory"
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

# Downloads and unpacks happen in directories of their own, and a staged file
# has a name nobody can predict; all of them go away when this script ends.
work_dirs=()
staging_files=()
cleanup() {
  local d
  for d in ${work_dirs[@]+"${work_dirs[@]}"}; do
    rm -rf -- "$d"
  done
  for d in ${staging_files[@]+"${staging_files[@]}"}; do
    rm -f -- "$d"
  done
}
trap cleanup EXIT

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    die "$1 is needed and was not found"
  fi
}

# HAVE MIN: succeeds when version HAVE is MIN or newer.
at_least() {
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]
}

cpuinfo=${PROC_CPUINFO:-/proc/cpuinfo}
cpu_flag() {
  [ -r "$cpuinfo" ] && grep -qw -- "$1" "$cpuinfo"
}

glibc_version() {
  ldd --version 2>/dev/null | head -n 1 | grep -oE '[0-9]+\.[0-9]+$' || true
}

macos_version() {
  sw_vers -productVersion 2>/dev/null || true
}

# none on a real computer; a name in a VM or a container; unknown when the
# machine cannot say. systemd-detect-virt prints "none" itself on a real
# computer, so no output at all means that it failed.
virtualization() {
  if command -v systemd-detect-virt >/dev/null 2>&1; then
    local found
    found=$(systemd-detect-virt 2>/dev/null) || true
    echo "${found:-unknown}"
  else
    echo unknown
  fi
}

# DIR FILE EXPECTED: succeeds when FILE in DIR has the expected SHA-256.
check_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$1" && printf '%s  %s\n' "$3" "$2" | sha256sum -c - >/dev/null 2>&1)
  else
    (cd "$1" && printf '%s  %s\n' "$3" "$2" | shasum -a 256 -c - >/dev/null 2>&1)
  fi
}

# FILE: its SHA-256, so a receipt speaks for one file and not only a version.
sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum <"$1" | cut -d' ' -f1
  else
    shasum -a 256 <"$1" | cut -d' ' -f1
  fi
}

# URL DEST: HTTPS only, into DEST.
fetch() {
  curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 900 \
    -o "$2" "$1"
}

bb_asset=""
bb_sha=""
bb_why=""
plan_blood_browser() {
  local os arch have major
  os=$(uname -s)
  arch=$(uname -m)
  case "$os $arch" in
    "Linux x86_64")
      bb_asset=blood-browser-linux-x64.gz
      bb_sha=$BLOOD_BROWSER_LINUX_X64_SHA256
      cpu_flag avx2 || {
        bb_why="the processor has no AVX2"
        return 1
      }
      ;;
    "Linux aarch64")
      bb_asset=blood-browser-linux-arm64.gz
      bb_sha=$BLOOD_BROWSER_LINUX_ARM64_SHA256
      cpu_flag asimddp || {
        bb_why="the processor has no Armv8.2 dot-product instructions"
        return 1
      }
      ;;
    "Darwin arm64")
      bb_asset=blood-browser-macos-arm64.gz
      bb_sha=$BLOOD_BROWSER_MACOS_ARM64_SHA256
      major=$(macos_version | cut -d. -f1)
      case "$major" in
        '' | *[!0-9]*)
          bb_why="the macOS version could not be read"
          return 1
          ;;
      esac
      [ "$major" -ge 15 ] || {
        bb_why="macOS 15 or later is needed, this is $(macos_version)"
        return 1
      }
      ;;
    "Darwin x86_64")
      bb_why="the Mac program needs Apple silicon"
      return 1
      ;;
    *)
      bb_why="no release for $os $arch"
      return 1
      ;;
  esac
  if [ "$os" = Linux ]; then
    have=$(glibc_version)
    if [ -z "$have" ] || ! at_least "$have" 2.28; then
      bb_why="glibc 2.28 or newer is needed, this machine has ${have:-none}"
      return 1
    fi
  fi
}

install_blood_browser() {
  local url="$BLOOD_BROWSER_RELEASES/v$BLOOD_BROWSER_VERSION/$bb_asset"
  local bin="$bb_prefix/bin"
  local dest="$bin/blood-browser"
  local receipt="$bin/.blood-browser-version"
  local work stage got
  [ ! -d "$dest" ] || die "$dest is a directory; move it away, then run again"
  echo "blood-browser $BLOOD_BROWSER_VERSION: from $url"
  if $dry_run; then
    echo "   would check: SHA-256 $bb_sha"
    echo "   would install: $dest (replacing what is there once the new file passed its check)"
    return 0
  fi
  if [ -x "$dest" ] && [ "$(cat "$receipt" 2>/dev/null || true)" = "$BLOOD_BROWSER_VERSION $(sha256_of "$dest")" ]; then
    echo "   already installed: $dest"
    return 0
  fi
  need curl
  need gunzip
  echo "   checking: SHA-256 $bb_sha"
  work=$(mktemp -d)
  work_dirs+=("$work")
  fetch "$url" "$work/$bb_asset" || die "download failed: $url"
  check_sha256 "$work" "$bb_asset" "$bb_sha" ||
    die "$bb_asset does not match its SHA-256; nothing was installed"
  mkdir -p "$bin"
  stage=$(mktemp "$bin/.blood-browser.XXXXXX")
  staging_files+=("$stage")
  gunzip -c "$work/$bb_asset" >"$stage"
  chmod 755 "$stage"
  if ! got=$("$stage" version 2>/dev/null) ||
    [ "$got" != "blood-browser $BLOOD_BROWSER_VERSION" ]; then
    die "the downloaded program did not print 'blood-browser $BLOOD_BROWSER_VERSION', it printed '${got:-nothing}'; nothing was installed"
  fi
  mv -f "$stage" "$dest"
  printf '%s %s\n' "$BLOOD_BROWSER_VERSION" "$(sha256_of "$dest")" >"$receipt"
  echo "   installed: $dest"
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) echo "   $bin is not on PATH: add it, or call $dest by its full name" ;;
  esac
}

td_asset=""
td_why=""
plan_tinydroid() {
  local os arch have virt
  os=$(uname -s)
  arch=$(uname -m)
  if [ "$os $arch" != "Linux x86_64" ]; then
    td_why="it runs on a real Linux x86-64 computer only, and this is $os $arch (Windows has tinydroid.exe, a Mac has nothing)"
    return 1
  fi
  td_asset="tinydroid-v$TINYDROID_VERSION-linux-x86_64.tar.xz"
  have=$(glibc_version)
  if [ -z "$have" ] || ! at_least "$have" 2.35; then
    td_why="glibc 2.35 or newer is needed, this machine has ${have:-none}"
    return 1
  fi
  virt=$(virtualization)
  if [ "$virt" = unknown ]; then
    td_why="it cannot tell whether this machine is a VM or a container (systemd-detect-virt is missing or gave no answer), and Tinydroid starts in neither"
    return 1
  fi
  if [ "$virt" != none ]; then
    td_why="Tinydroid does not start in a VM or a container, and this machine reports '$virt'"
    return 1
  fi
}

# A complete unpack has its program and its Android image.
tinydroid_complete() {
  [ -x "$1/tinydroid" ] && [ -d "$1/image" ]
}

# UNPACKED LINK: point LINK at UNPACKED; never replace a real file or directory.
tinydroid_link() {
  if [ -e "$2" ] && [ ! -L "$2" ]; then
    die "refusing to replace $2: it is there already and is not a symbolic link"
  fi
  ln -sfn "$1" "$2"
}

install_tinydroid() {
  local url="$TINYDROID_RELEASES/v$TINYDROID_VERSION/$td_asset"
  local into="$td_prefix/tinydroid-v$TINYDROID_VERSION"
  local unpacked="$into/tinydroid-linux-x86_64"
  local link="$td_prefix/tinydroid"
  local work unpack sha
  sha=$TINYDROID_LINUX_X64_SHA256
  echo "Tinydroid $TINYDROID_VERSION: from $url"
  if $dry_run; then
    echo "   would check: SHA-256 $sha"
    echo "   would unpack into: $into"
    echo "   would link: $link -> $unpacked"
    return 0
  fi
  if tinydroid_complete "$unpacked"; then
    tinydroid_link "$unpacked" "$link"
    echo "   already unpacked: $link/tinydroid is the program"
    return 0
  fi
  # The archive's own directory becomes the versioned directory's content:
  #   $into/tinydroid-linux-x86_64/{tinydroid,image,...}
  # An empty $into is what an interrupted run leaves; anything else that is
  # not complete is not this script's to remove.
  if [ -e "$into" ]; then
    if [ -d "$into" ] && [ -z "$(ls -A "$into")" ]; then
      rmdir "$into"
    else
      die "$into is there but is not a complete unpack (no program or no image); move it away, then run again"
    fi
  fi
  need curl
  need tar
  need xz
  echo "   checking: SHA-256 $sha"
  work=$(mktemp -d)
  work_dirs+=("$work")
  fetch "$url" "$work/$td_asset" || die "download failed: $url"
  check_sha256 "$work" "$td_asset" "$sha" ||
    die "$td_asset does not match its SHA-256; nothing was installed"
  mkdir -p "$td_prefix" "$into"
  unpack=$(mktemp -d "$td_prefix/.tinydroid-unpack.XXXXXX")
  work_dirs+=("$unpack")
  tar -xJf "$work/$td_asset" -C "$unpack"
  tinydroid_complete "$unpack/tinydroid-linux-x86_64" ||
    die "the archive did not unpack into a program and an image; nothing was published"
  mv "$unpack/tinydroid-linux-x86_64" "$into/"
  tinydroid_link "$unpacked" "$link"
  echo "   installed: $link/tinydroid, unpacked at $into"
}

refused=0
want_bb=false
want_td=false
case "${only:-all}" in
  all)
    want_bb=true
    want_td=true
    ;;
  blood-browser) want_bb=true ;;
  tinydroid) want_td=true ;;
esac

if $want_bb; then
  if plan_blood_browser; then
    install_blood_browser
  else
    echo "blood-browser: not installed, $bb_why" >&2
    echo "   docs/runbooks/local-test-engines.md, section 1, says what to do instead" >&2
    refused=1
  fi
fi
if $want_td; then
  if plan_tinydroid; then
    install_tinydroid
  else
    echo "Tinydroid: not installed, $td_why" >&2
    echo "   docs/runbooks/local-test-engines.md, section 1, says what to do instead" >&2
    refused=1
  fi
fi
[ "$refused" -eq 0 ] || exit 3
