#!/bin/bash
set -euo pipefail
export PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"
support="$HOME/Library/Application Support/CBB Dynasty Transfers"
source_file=$(osascript -e 'POSIX path of (choose file with prompt "Open a CBB Dynasty .sqlite export in a separate laptop profile")') || exit 0
echo 'Quit CBB Dynasty when you want to send the save back to Android.'
python3 "$support/transfer.py" "$source_file" --play "$support/cbb-dynasty.app/Contents/MacOS/cbb-dynasty"
echo 'Your new transfer file is in Downloads. Import that file on your phone.'
