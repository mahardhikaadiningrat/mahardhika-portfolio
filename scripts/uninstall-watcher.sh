#!/bin/bash
set -e

LABEL="id.my.mahardhikaadiningrat.article-watcher"
PLIST_PATH="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ -f "$PLIST_PATH" ]; then
  launchctl bootout "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "✅ Background Watcher dihentikan dan dihapus."
else
  echo "ℹ️  Background Watcher tidak terpasang."
fi
