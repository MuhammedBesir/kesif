#!/usr/bin/env bash
# Günlük çalışma: projeleri tarar, kartları yazar, sonucu depoya gönderir. Vercel gönderimden sonra sayfayı yeniler.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

set -a
. "${KESIF_ENV:-$HOME/.config/kesif/env}" # ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN
set +a
GITHUB_TOKEN="$(gh auth token)"
export GITHUB_TOKEN
export HISTORY_LIMIT="${HISTORY_LIMIT:-2500}" # kişisel GitHub oturumunun sınırı saatte 5000 istek

git pull --rebase --quiet # önceki gün gönderilememiş kayıt varsa onu da taşır
npm ci --silent --no-audit --no-fund
npm run --silent bot
git add data web/public
if git diff --cached --quiet; then exit 0; fi
git commit --quiet -m "data: $(date +%F)"
git pull --rebase --quiet # tarama sürerken başka bir gönderim olmuş olabilir
git push --quiet
