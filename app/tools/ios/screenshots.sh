#!/usr/bin/env bash
# iOS 模拟器截图：浅色用中文、深色用英文，各截引导页和首页。
# 只用 Xcode 自带的 simctl；不用 openurl 跳页，它在 GitHub 的机器上会一直卡住。
# 用法：bash tools/ios/screenshots.sh <Dorm.app>
set -euo pipefail

APP="$1"
ID=com.xmumdorm.app
DEVICE=$(xcrun simctl list devices available -j | jq -r '[.devices[][] | select(.name | startswith("iPhone"))][0].udid')

xcrun simctl boot "$DEVICE"
xcrun simctl bootstatus "$DEVICE" -b > /dev/null

shot() { xcrun simctl io "$DEVICE" screenshot "$OUT/$1.png" > /dev/null 2>&1; echo "已截 $OUT/$1"; }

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
done
