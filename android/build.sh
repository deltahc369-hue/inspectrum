#!/usr/bin/env bash
# Build APK Inspectrum tanpa Gradle.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PROJECT="$(cd "$ROOT/.." && pwd)"
BUILD="$ROOT/build"
DIST="$PROJECT/dist"
VERSION="1.0.0"
APK_NAME="inspectrum-$VERSION.apk"

SDK_JAR="${ANDROID_JAR:-/tmp/opencode/platform35/android-35/android.jar}"
if [ ! -f "$SDK_JAR" ]; then
  SDK_JAR="/usr/lib/android-sdk/platforms/android-23/android.jar"
fi
if [ ! -f "$SDK_JAR" ]; then
  echo "android.jar tidak ditemukan. Set ANDROID_JAR ke android.jar platform Android." >&2
  exit 1
fi

AAPT2="${AAPT2:-aapt2}"
DX="${DX:-/usr/lib/android-sdk/build-tools/debian/dx}"
ZIPALIGN="${ZIPALIGN:-zipalign}"
APKSIGNER="${APKSIGNER:-apksigner}"
KEYSTORE="$ROOT/.keys/inspectrum.keystore"
KEY_ALIAS="inspectrum"
KEY_PASS="android"

for tool in "$AAPT2" "$DX" "$ZIPALIGN" "$APKSIGNER"; do
  if [ ! -x "$tool" ] && ! command -v "$tool" >/dev/null 2>&1; then
    echo "Tool tidak ditemukan: $tool" >&2
    exit 1
  fi
done

rm -rf "$BUILD"
mkdir -p "$BUILD/classes" "$BUILD/gen" "$DIST"

echo "[1/6] Kompilasi resource"
"$AAPT2" compile --dir "$ROOT/res" -o "$BUILD/res.zip"

echo "[2/6] Link manifest, resource, dan assets"
"$AAPT2" link \
  -o "$BUILD/base.apk" \
  -I "$SDK_JAR" \
  --manifest "$ROOT/AndroidManifest.xml" \
  -R "$BUILD/res.zip" \
  -A "$ROOT/assets" \
  --java "$BUILD/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --auto-add-overlay

echo "[3/6] Kompilasi Java"
find "$ROOT/src" -name '*.java' > "$BUILD/sources.txt"
javac --release 8 -encoding UTF-8 -cp "$SDK_JAR" -d "$BUILD/classes" @"$BUILD/sources.txt"

echo "[4/6] Buat classes.dex"
"$DX" --dex --output="$BUILD/classes.dex" "$BUILD/classes"

echo "[5/6] Paketkan dan sejajarkan APK"
python3 - "$BUILD/base.apk" "$BUILD/classes.dex" <<'PY'
import shutil
import sys
import zipfile

apk, dex = sys.argv[1], sys.argv[2]
tmp = apk + ".tmp"
with zipfile.ZipFile(apk, "r") as source:
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as target:
        for item in source.infolist():
            target.writestr(item, source.read(item.filename))
        target.write(dex, "classes.dex")
shutil.move(tmp, apk)
PY
"$ZIPALIGN" -f 4 "$BUILD/base.apk" "$BUILD/aligned.apk"

echo "[6/6] Tanda tangani APK"
mkdir -p "$(dirname "$KEYSTORE")"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass "$KEY_PASS" \
    -keypass "$KEY_PASS" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Inspectrum, OU=Debug, O=Inspectrum, L=Local, S=Local, C=ID" \
    >/dev/null 2>&1
fi

"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-pass "pass:$KEY_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --ks-key-alias "$KEY_ALIAS" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$DIST/$APK_NAME" \
  "$BUILD/aligned.apk"

"$APKSIGNER" verify --verbose "$DIST/$APK_NAME"
rm -f "$DIST/$APK_NAME.idsig"

echo
echo "APK siap: $DIST/$APK_NAME"
ls -lh "$DIST/$APK_NAME"
