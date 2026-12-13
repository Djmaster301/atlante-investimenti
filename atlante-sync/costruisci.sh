#!/bin/zsh
set -eu
cd "$(dirname "$0")"
app="../outputs/Collega iPhone.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp ../docs/Atlante-pubblico-QR.png "$app/Contents/Resources/apri.png"
cp ../sites/atlante-cloudflare/public/icon-512.png "$app/Contents/Resources/Atlante.png"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Collega iPhone</string>
<key>CFBundleDisplayName</key><string>Collega iPhone</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIdentifier</key><string>it.atlante.pairing</string>
<key>CFBundleExecutable</key><string>Collega</string>
<key>CFBundleVersion</key><string>2</string>
<key>CFBundleShortVersionString</key><string>2.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
swiftc -module-cache-path "${TMPDIR:-/tmp}/atlante-module-cache" Pairing.swift -o "$app/Contents/MacOS/Collega"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
"$app/Contents/MacOS/Collega" --check
