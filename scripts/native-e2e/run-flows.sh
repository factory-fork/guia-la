#!/usr/bin/env bash
# Runs one Maestro flow REPEAT times against an installed Android app and
# records per-run results (Phase 05, task 8: S13, the flake rate).
#
# Env:
#   APK_PATH  release APK installed once before the loop
#   OUT_DIR   where results.tsv, the JUnit XML and the debug output go
#   FLOW      the Maestro flow file
#   REPEAT    1..20 iterations (default 1)
#
# A failed iteration is recorded, not fatal: the loop always finishes so the
# flake rate has a denominator. Exit 0 only when every iteration passed.
set -euo pipefail

REPEAT="${REPEAT:-1}"

if ! [[ "$REPEAT" =~ ^[0-9]+$ ]] || [ "$REPEAT" -lt 1 ] || [ "$REPEAT" -gt 20 ]; then
  echo "error: REPEAT must be an integer from 1 to 20 (got '$REPEAT')" >&2
  exit 2
fi

for name in APK_PATH OUT_DIR FLOW; do
  if [ -z "${!name:-}" ]; then
    echo "error: $name is required" >&2
    exit 2
  fi
done

mkdir -p "$OUT_DIR"
adb install -r "$APK_PATH"

printf 'run\tresult\tseconds\texit\n' > "$OUT_DIR/results.tsv"
passes=0

for ((i = 1; i <= REPEAT; i++)); do
  start=$(date +%s)
  code=0
  maestro test "$FLOW" \
    --format junit --output "$OUT_DIR/run-$i.xml" \
    --test-output-dir "$OUT_DIR/run-$i" \
    --debug-output "$OUT_DIR/run-$i" \
    --flatten-debug-output || code=$?
  seconds=$(( $(date +%s) - start ))

  if [ "$code" -eq 0 ]; then
    result=pass
    passes=$((passes + 1))
  else
    result=fail
  fi
  printf '%s\t%s\t%s\t%s\n' "$i" "$result" "$seconds" "$code" >> "$OUT_DIR/results.tsv"
done

echo "Maestro smoke flow: $passes/$REPEAT run(s) passed"
cat "$OUT_DIR/results.tsv"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Native E2E smoke results"
    echo
    echo "| run | result | seconds | exit |"
    echo "| --- | --- | --- | --- |"
    while IFS=$'\t' read -r run result seconds code; do
      echo "| $run | $result | $seconds | $code |"
    done < <(tail -n +2 "$OUT_DIR/results.tsv")
  } >> "$GITHUB_STEP_SUMMARY"
fi

if [ "$passes" -ne "$REPEAT" ]; then
  exit 1
fi
exit 0
