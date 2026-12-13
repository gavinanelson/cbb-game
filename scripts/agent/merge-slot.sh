#!/usr/bin/env bash
# Serialize the final T3 merge call across worktrees sharing this Git directory.
# This never pushes or merges. GitHub checks and human review stay with the agent.
set -euo pipefail

ref=refs/cbb/merge-slot
fail() { echo "$*" >&2; exit 1; }
[[ $# == 2 && $2 =~ ^[0-9a-f]{40}$ ]] || fail 'usage: merge-slot.sh acquire <PR head SHA> | release <slot token>'
if [[ $1 == release ]]; then
  git update-ref --no-deref -d "$ref" "$2"
  exit
fi
[[ $1 == acquire ]] || fail 'expected acquire or release'
branch=$(git symbolic-ref --quiet --short HEAD) || fail 'detached HEAD'
[[ $branch != main && $(git rev-parse HEAD) == "$2" ]] || fail 'expected the reviewed PR branch and SHA'
dirty=$(git status --porcelain)
[[ -z $dirty ]] || fail 'uncommitted work in this worktree'

# Take the slot before checking origin. Compare-and-swap also protects against a
# delayed release from a previous owner. An interrupted turn expires in 2 minutes.
old=$(git rev-parse --verify -q "$ref" || true)
now=$(date +%s)
if [[ -n $old ]]; then
  read -r expires owner _ < <(git cat-file blob "$old")
  [[ $expires =~ ^[0-9]+$ ]] || fail 'invalid slot'
  (( now >= expires )) || fail "merge in progress on $owner, retry after $expires (Unix time)"
fi
expires=$((now + 120))
token=$(echo "$expires $branch $2 $$" | git hash-object -w --stdin)
git update-ref --no-deref "$ref" "$token" "$old" || fail 'another worktree acquired the slot'
trap 'git update-ref --no-deref -d "$ref" "$token"' EXIT

refs=$(git ls-remote --refs origin refs/heads/main "refs/heads/$branch")
base=$(awk '$2 == "refs/heads/main" {print $1}' <<< "$refs")
remote=$(awk -v name="refs/heads/$branch" '$2 == name {print $1}' <<< "$refs")
[[ $remote == "$2" ]] || fail 'PR branch missing or moved on origin'
[[ -n $base ]] && git merge-base --is-ancestor "$base" "$2" || fail 'fetch and integrate current origin/main, then validate again'
[[ $base != "$2" ]] || fail 'branch already at main'
(( $(date +%s) < expires )) || fail 'slot expired'
echo "base=$base token=$token expires=$expires"
trap - EXIT
