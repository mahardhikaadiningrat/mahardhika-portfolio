#!/bin/bash
set -e

LABEL="id.my.mahardhikaadiningrat.article-watcher"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST_PATH="$PLIST_DIR/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs"
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE_BIN="$(command -v node)"

if [ -z "$NODE_BIN" ]; then
  echo "❌ Node.js tidak ditemukan di PATH."
  exit 1
fi

mkdir -p "$PLIST_DIR" "$LOG_DIR" "$HOME/Downloads/draft-artikel"

# Hentikan service lama jika sudah ada
launchctl bootout "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN</string>
    <string>$REPO_DIR/scripts/watch-article.mjs</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$REPO_DIR</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$LOG_DIR/mahardhika-article-watcher.log</string>
  <key>StandardErrorPath</key>
  <string>$LOG_DIR/mahardhika-article-watcher.err.log</string>
</dict>
</plist>
EOF

launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH" 2>/dev/null || launchctl load -w "$PLIST_PATH"

echo "✅ Background Watcher aktif!"
echo "   - Otomatis jalan saat Mac menyala"
echo "   - Memantau Clipboard & ~/Downloads/draft-artikel"
echo "   - Log: $LOG_DIR/mahardhika-article-watcher.log"
