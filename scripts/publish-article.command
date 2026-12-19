#!/bin/zsh
cd "$(dirname "$0")/.." || exit 1
node scripts/publish-article.mjs
EXIT_CODE=$?
if [ $EXIT_CODE -ne 0 ]; then
  echo ""
  echo "Tekan Enter untuk menutup..."
  read -r
fi
exit $EXIT_CODE
