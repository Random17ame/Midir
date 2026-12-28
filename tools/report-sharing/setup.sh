#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
echo 'Enable R2 in the Cloudflare dashboard first. R2 can incur usage charges.'
npx --yes wrangler@4 login
npx --yes wrangler@4 deploy
key=$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))")
printf '%s\n' "$key" | npx --yes wrangler@4 secret put UPLOAD_KEY
printf '\nCopy the deployed HTTPS workers.dev URL and this private upload key into Midir Settings > Share Links. Running setup again rotates it.\n%s\n' "$key"
