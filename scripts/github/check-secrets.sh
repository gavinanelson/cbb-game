#!/usr/bin/env bash
set -euo pipefail
# Report paths only. Never print a matching credential in logs.
status=0
git grep --cached -IlE -e '(AKIA|ASIA)[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9_]{36,}|github_pat_[A-Za-z0-9_]{40,}|sk-[A-Za-z0-9_-]{32,}|-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----' || status=$?
case $status in
  0) echo 'Possible credentials in the files above.' >&2; exit 1 ;;
  1) exit 0 ;;
  *) exit "$status" ;;
esac
