#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" 2>/dev/null; then
  echo '需要 Node.js 24 或更新版本。安装后重新打开此文件。'
  exit 1
fi
exec node --env-file-if-exists=.env src/server/main.ts --open
