#!/bin/zsh
# Screenshots of the Flash-Next IQ3_XXS board (agent-test/par-full-flash-iq3xxs/integ, eda8e3f), user request 2026-12-07.
# Uses the evaluated copy in VM board-a (~/eval-flash3, same commit, already installed and built), a NEW database board_shots
# and port 4100 so the evaluation database board_evalflash3 is not touched. Admin password for board_shots is generated here,
# kept only in the VM (~/shots/admin-password.txt), never printed.
# Output: VM ~/shots/*.png -> host agent-test/board-screenshots/png/, server log agent-test/board-screenshots/server.log
cd "${0:A:h}"
LIMA=~/ws/llm/tools/lima/bin/limactl
$LIMA copy take-screenshots.mjs board-a:/tmp/take-screenshots.mjs
$LIMA shell board-a bash -lc '
set -e
trap "fuser -k 4100/tcp 2>/dev/null || true" EXIT
export PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
mkdir -p ~/shots ~/eval-flash3/screenshot-tool
mv /tmp/take-screenshots.mjs ~/eval-flash3/screenshot-tool/take-screenshots.mjs
rm -f ~/shots/*.png
[ -s ~/shots/admin-password.txt ] || (openssl rand -hex 12 > ~/shots/admin-password.txt)
cd ~/eval-flash3
set -a; . server/.env; set +a
export PGDATABASE=board_shots PORT=4100 APP_ORIGIN=http://localhost:4100
export ADMIN_EMAIL=admin@example.com ADMIN_NAME=관리자 ADMIN_PASSWORD=$(cat ~/shots/admin-password.txt)
fuser -k 4100/tcp 2>/dev/null || true
psql -d postgres -qc "drop database if exists board_shots" && psql -d postgres -qc "create database board_shots"
npm run migrate > ~/shots/migrate.log 2>&1
npm run seed > ~/shots/seed.log 2>&1
cd server && setsid nohup npm start > ~/shots/server.log 2>&1 < /dev/null & disown; cd ~/eval-flash3
for i in $(seq 60); do curl -sf http://localhost:4100/api/health >/dev/null && break; sleep 1; done
curl -sf http://localhost:4100/api/health && echo
cd screenshot-tool && node take-screenshots.mjs
fuser -k 4100/tcp 2>/dev/null || true
'
mkdir -p png
for f in 01-post-list 02-post-detail 03-search 04-category-filter 05-post-edit 06-login 07-signup 08-admin-categories 09-admin-users 10-mobile-list; do $LIMA copy "board-a:/home/$(whoami).guest/shots/$f.png" png/; done
$LIMA copy "board-a:/home/$(whoami).guest/shots/server.log" server.log
ls -la png
