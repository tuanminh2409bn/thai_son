#!/bin/bash
# Unsigned loopback artifacts only. Run on macOS with ANDROID_HOME and JDK configured.
set -eu
umask 077
: "${ANDROID_HOME:?Cần Android SDK}"
: "${JAVA_HOME:?Cần JDK}"
export PATH="$JAVA_HOME/bin:$PATH" FLUTTER_SUPPRESS_ANALYTICS=true
test "$#" = 1
mkdir "$1"
out=$(cd "$1" && pwd)
cd "$(dirname "$0")"
base=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/ts-release.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cp -R lib pubspec.yaml pubspec.lock analysis_options.yaml "$work/"
rsync -a --exclude=.gradle --exclude=build --exclude=local.properties --exclude=ephemeral --exclude=Generated.xcconfig --exclude=flutter_export_environment.sh --exclude=xcuserdata android ios "$work/"
cd "$work"
flutter pub get --offline
cmp pubspec.lock "$base/pubspec.lock"
build(){
  flutter build "$@" --release --dart-define=THAI_SON_URL=https://127.0.0.1:4181 -t lib/main.dart
  cmp pubspec.lock "$base/pubspec.lock"
}
build apk
cp build/app/outputs/apk/release/app-release-unsigned.apk "$out/"
build appbundle
cp build/app/outputs/bundle/release/app-release.aab "$out/app-release-unsigned.aab"
build ios --no-codesign
ditto -c -k --keepParent build/ios/iphoneos/Runner.app "$out/ThaiSon-iOS-Release-unsigned.zip"
python3 "$base/verify-local.py" "$out" > "$out/SHA256"
cd "$out"
shasum -a 256 -c SHA256
