#!/bin/sh
# check.sh        type-check every listing strictly, then run every chapter's tests with plain node
# check.sh 60     the same, but run only the tests of chapter 60
set -e
cd "$(dirname "$0")"
npx tsc -p .
echo "types ok"
# sort -n runs chapters in number order (56, 57, ... 108), not shell order (100 before 56)
for f in $(ls -d ${1:-[0-9]*}-*/test*.ts | sort -n); do echo "== node $f"; node "$f"; done
