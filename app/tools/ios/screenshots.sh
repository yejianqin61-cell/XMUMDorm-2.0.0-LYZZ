#!/usr/bin/env bash
# iOS 模拟器截图：浅色用中文、深色用英文，逐页截一张。只用 Xcode 自带的 simctl。
# 用法：bash tools/ios/screenshots.sh <Dorm.app>
set -euo pipefail

APP="$1"
ID=com.xmumdorm.app
DEVICE=$(xcrun simctl list devices available -j | jq -r '[.devices[][] | select(.name | startswith("iPhone"))][0].udid')
PREFS="$HOME/Library/Developer/CoreSimulator/Devices/$DEVICE/data/Library/Preferences"

xcrun simctl boot "$DEVICE"
xcrun simctl bootstatus "$DEVICE" -b > /dev/null

# 预先同意「用 Dorm 打开」，否则每个链接都会先弹系统询问；写完要重启模拟器才生效
xcrun simctl shutdown "$DEVICE"
mkdir -p "$PREFS"
APPROVAL="$PREFS/com.apple.launchservices.schemeapproval.plist"
[ -f "$APPROVAL" ] || plutil -create binary1 "$APPROVAL"
/usr/libexec/PlistBuddy -c "Add :com.apple.CoreSimulator.CoreSimulatorBridge--\>xmumdorm string $ID" "$APPROVAL" || true
plutil -p "$APPROVAL"
xcrun simctl boot "$DEVICE"
xcrun simctl bootstatus "$DEVICE" -b > /dev/null

shot() { xcrun simctl io "$DEVICE" screenshot "$OUT/$1.png" > /dev/null 2>&1; echo "已截 $OUT/$1"; }
open_page() { xcrun simctl openurl "$DEVICE" "$2"; sleep 12; shot "$1"; }

for LOOK in light dark; do
  OUT="shots-$LOOK"; mkdir -p "$OUT"
  if [ "$LOOK" = light ]; then LANG_ARG='(zh-Hans)'; else LANG_ARG='(en)'; fi
  xcrun simctl uninstall "$DEVICE" "$ID" || true
  xcrun simctl install "$DEVICE" "$APP"
  xcrun simctl ui "$DEVICE" appearance "$LOOK"
  # 首次打开是引导；第二次打开就不再出现
  xcrun simctl launch "$DEVICE" "$ID" -AppleLanguages "$LANG_ARG"; sleep 45; shot 01-onboarding
  xcrun simctl terminate "$DEVICE" "$ID"
  xcrun simctl launch "$DEVICE" "$ID" -AppleLanguages "$LANG_ARG"; sleep 20; shot 02-launch
  open_page 03-square 'xmumdorm:///'
  open_page 04-tools 'xmumdorm:///tools'
  open_page 05-mailbox 'xmumdorm:///mailbox'
  open_page 06-me 'xmumdorm:///me'
  open_page 07-settings 'xmumdorm:///me/settings'
  open_page 08-login 'xmumdorm:///login'
  open_page 09-canteen 'xmumdorm:///canteen'
  open_page 10-timetable 'xmumdorm:///tools/timetable'
done
