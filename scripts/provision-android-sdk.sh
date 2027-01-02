#!/usr/bin/env bash
# Reproducible Android SDK provisioning for FitCoach 2.0 builds.
# Verified working 2026-12-27 in the project's Linux build environment
# (JDK 21, after the host dl.google.com was allowed).
#
# Installs a self-contained SDK under $ANDROID_HOME (default: ~/android-sdk):
#   command-line tools, platform-tools, platform android-35, build-tools 35.0.0.
# Idempotent: re-running only fetches what is missing.
set -euo pipefail

ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"
CLT_VER="11076708"   # command-line tools build (Google)
PLATFORM="platforms;android-35"
BUILDTOOLS="build-tools;35.0.0"

echo "ANDROID_HOME=$ANDROID_HOME"
mkdir -p "$ANDROID_HOME/cmdline-tools"

if [ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
  echo "Downloading command-line tools ($CLT_VER)..."
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/clt.zip" \
    "https://dl.google.com/android/repository/commandlinetools-linux-${CLT_VER}_latest.zip"
  unzip -q "$tmp/clt.zip" -d "$tmp/_clt"
  mv "$tmp/_clt/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
  rm -rf "$tmp"
fi

SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
yes | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
"$SDKMANAGER" "platform-tools" "$PLATFORM" "$BUILDTOOLS"

echo "Provisioned. Verify:"
echo "  $ANDROID_HOME/build-tools/35.0.0/apksigner version"
echo "Add to your shell: export ANDROID_HOME=$ANDROID_HOME"
