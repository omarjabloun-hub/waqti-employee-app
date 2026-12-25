#!/usr/bin/env bash
# Runs the two walks on the emulator, prints what the phone showed, and fails
# when a walk failed. One file, because the emulator action starts a new shell
# for every line of its script: a result kept in a variable was lost there.
failed=0
for walk in smoke offline; do
  maestro test "maestro/$walk.yaml" --test-output-dir=maestro-out || { echo "::error::The walk maestro/$walk.yaml failed"; failed=1; }
done
adb shell cmd connectivity airplane-mode disable || true
adb logcat -d | grep -E "ReactNativeJS|AndroidRuntime" | tail -80
bash scripts/print-shots.sh shots
exit $failed
