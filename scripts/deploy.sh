#!/usr/bin/env bash
# Build the site and publish dist/ to the gh-pages branch (served by GitHub Pages).
# Works locally (pushes with your git credentials) and in GitHub Actions (pushes with GITHUB_TOKEN).
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "${GITHUB_TOKEN:-}" && -n "${GITHUB_REPOSITORY:-}" ]]; then
  REMOTE="https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
else
  REMOTE="$(git remote get-url origin)"
fi
NAME="$(git config user.name || echo deploy)"
EMAIL="$(git config user.email || echo deploy@users.noreply.github.com)"
URL="$(node --input-type=module -e "const c = (await import('./astro.config.mjs')).default; console.log((c.site ?? '') + (c.base ?? '/'))")"
npm run build
touch dist/.nojekyll            # Astro's _astro/ folder would otherwise be hidden by Jekyll
cd dist
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="$NAME" -c user.email="$EMAIL" commit -q -m "Deploy $(git -C .. rev-parse --short HEAD)"
git push -q -f "$REMOTE" gh-pages
rm -rf .git
echo "Deployed. Live in a minute or two at $URL"
