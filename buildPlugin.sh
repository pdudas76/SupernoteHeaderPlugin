#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# buildPlugin.sh  —  bundle header_plugin into a .snplg file
# Run from inside the header_plugin/ directory:
#   cd header_plugin && ../plugin/buildPlugin.sh
# Or run from the repo root:
#   plugin/buildPlugin.sh
# ─────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_DIR="$SCRIPT_DIR/../header_plugin"
BUILD_DIR="$PLUGIN_DIR/build"
OUT="$BUILD_DIR/plugin.snplg"

echo "▶ Building Supernote Header Plugin"
echo "  plugin dir : $PLUGIN_DIR"
echo "  output     : $OUT"

# ── 1. Sanity checks ─────────────────────────────────────────
if [ ! -d "$PLUGIN_DIR" ]; then
  echo ""
  echo "  ✗ header_plugin/ not found."
  echo "    Scaffold it first:"
  echo ""
  echo "    npx @react-native-community/cli init header_plugin \\"
  echo "      --template @supernote-plugin/sn-plugin-template \\"
  echo "      --version 0.79.2"
  echo ""
  exit 1
fi

if [ ! -f "$PLUGIN_DIR/package.json" ]; then
  echo "  ✗ package.json missing — did you run 'npm install' inside header_plugin/?"
  exit 1
fi

# ── 2. Install deps if node_modules absent ───────────────────
if [ ! -d "$PLUGIN_DIR/node_modules" ]; then
  echo "  ⏳ node_modules missing — running npm install …"
  (cd "$PLUGIN_DIR" && npm install)
fi

# ── 2.5. Auto-increment plugin version ───────────────────────
# PluginConfig.json's versionName is what the host displays in Settings →
# Apps → Plugins (build.gradle's own versionCode/versionName are just the
# APK manifest's — not shown there), so bump that one on every build so
# you can tell which .snplg you actually installed.
node -e "
const fs = require('fs');
const p = '$PLUGIN_DIR/android/app/src/main/assets/PluginConfig.json';
const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
cfg.versionCode = (cfg.versionCode || 0) + 1;
cfg.versionName = '1.0.' + cfg.versionCode;
fs.writeFileSync(p, JSON.stringify(cfg, null, 2) + '\n');
console.log('  ⏳ Plugin version -> ' + cfg.versionName + ' (code ' + cfg.versionCode + ')');
"

# ── 3. JS bundle ─────────────────────────────────────────────
echo "  ⏳ Bundling JS …"
(cd "$PLUGIN_DIR" && npx react-native bundle \
  --entry-file index.js \
  --bundle-output android/app/src/main/assets/index.android.bundle \
  --platform android \
  --dev false \
  --assets-dest android/app/src/main/res)

# ── 4. Gradle assemble ───────────────────────────────────────
echo "  ⏳ Running Gradle build …"
(cd "$PLUGIN_DIR/android" && ./gradlew assembleRelease --quiet)

APK="$PLUGIN_DIR/android/app/build/outputs/apk/release/app-release.apk"
if [ ! -f "$APK" ]; then
  echo "  ✗ APK not found at expected path:"
  echo "    $APK"
  echo "    Check Gradle output above for errors."
  exit 1
fi

# ── 5. Repack APK → .snplg ───────────────────────────────────
#   .snplg is a ZIP (same as APK) with the extension renamed.
mkdir -p "$BUILD_DIR"
cp "$APK" "$OUT"

# The host installer unzips the .snplg and reads PluginConfig.json
# from the ARCHIVE ROOT (not assets/), and separately scans the ROOT
# (non-recursively) for a *.bundle file. Gradle only bundles both
# under assets/, so inject root-level copies of each here.
(cd "$PLUGIN_DIR" && zip -j "$OUT" \
  android/app/src/main/assets/PluginConfig.json \
  android/app/src/main/assets/index.android.bundle)
echo "  ✓ Plugin built → $OUT"

# ── 6. ADB install (optional — skip if device not connected) ─
if command -v adb &>/dev/null; then
  ADB_DEVICES=$(adb devices | grep -v "List of" | grep "device$" | wc -l | tr -d ' ')
  if [ "$ADB_DEVICES" -gt "0" ]; then
    echo "  ⏳ Device found — pushing to /sdcard/MyStyle/ …"
    adb push "$OUT" /sdcard/MyStyle/plugin.snplg
    echo "  ✓ Pushed. On device: Settings → Apps → Plugins → Add Plugin → select plugin.snplg"
  else
    echo "  ℹ No ADB device connected. To install manually:"
    echo "    1. Copy $OUT to the device's MyStyle/ folder"
    echo "    2. Settings → Apps → Plugins → Add Plugin → select plugin.snplg"
  fi
else
  echo "  ℹ adb not found. Manual install:"
  echo "    1. Copy $OUT to the device's MyStyle/ folder"
  echo "    2. Settings → Apps → Plugins → Add Plugin → select plugin.snplg"
fi

echo ""
echo "  ✅ Done."
