# CBB Dynasty for Android

This experimental build targets ARM64 phones with Android 9 or later and a
current Android System WebView. Install the signed APK, then open CBB Dynasty.
The game runs on the phone. Its manifest requests no internet or shared
storage permission. The Android file picker can use Drive when you are online.

## Play on a phone

To update, open the new APK in Downloads and choose **Update**. Keep the
installed app and its data. If Android asks to uninstall the old app, cancel
and export any dynasty you want to keep first.

Home shows the next opponent. Tap **Advance to next game**, then **Choose
how to play**. Pick **Instant** and **Start Instant** for a final and box
score. Watch and Live coach advance in steps. Finish the session before
switching devices.

**Roster** separates projected starters, the bench, reserves and unavailable
players. The lineup uses your starters and saved minute targets. Tap **OVR**, **MIN**
or a season statistic to rank the team. Tap the same column to reverse it,
or **Show lineup** to restore the groups. MIN is the rotation plan. The
other statistics use recorded games. Tap a player for their profile.

**Edit minutes** opens **Plan**. Expand **Starting five** to choose starters.
Tap a name with a chevron to swap roles and minutes with a compatible teammate.
Named groups stay with the players you picked. With **Auto-balance** on, the
plus and minus buttons redistribute minutes to keep the team total at 200.

Use **Groups** to set priorities for two to five players. For example, choose
**Keep at least one on** for two ball handlers who can run the offense.
**Fives** estimates how the plan might fit together. **Results** shows who
actually shared the floor. Tap **Save** and confirm to keep the plan.

**Recruiting** opens your targets. Open **Class** to find another recruit
by name, region, rank or playing style. Narrow the list by position or pool.
The board loads in batches. **You** ranks your school for that prospect and
**Pts** shows attention spent this week. Tap a name to see the scouting range,
competing schools and priorities. Add a target to scout, spend attention or
arrange a visit. Set up a budget before reviewing an offer. **Offers** shows sent offers.
**Commits** lists players who committed to your school. During the
season, the calendar controls the recruiting week.

The top-right menu opens the other screens.
Android Back closes a player profile or the menu first, then returns to
the previous screen.

The phone uses the same Division I data and logos as the Mac game for new
dynasties. An imported dynasty keeps its original schools and players.
To start fresh while keeping your old save, choose **Menu → New Division I
dynasty**, then **Start new** and create your league. Return to the older
profile with **Menu → Saved copies**.

## Continue a dynasty

1. Keep a separate copy of your last good save. Pick **Import dynasty** and
   choose the exported SQLite file. After verification, tap **Open**. You can
   also start with **Create a dynasty**.
2. Finish or cancel any live game before transferring. Open **Menu** and
   **Export dynasty**. Give the file a new name and wait for confirmation
   before moving it to another device. Keep the app open during transfer.
3. On the Mac, run the transfer helper on the new file. It starts a separate
   profile, leaves the source alone, and writes a new SQLite file to Downloads
   when you quit. Pick that file in **Menu → Import dynasty** on Android.
   **Saved copies** switches profiles. Uninstalling removes phone profiles.

Use one device at a time. Files are snapshots. There is no automatic sync or
merge. Keep exports private and use a new export for every handoff. Do not
move a running database by copying its main file alone.

## Build on the Mac

Install the repository toolchain, run `npm ci`, and add the Rust target with
`rustup target add aarch64-linux-android --toolchain 1.97.1`. The build uses
JDK 17, Android SDK platform 36, build tools 36.0.0 and NDK 27.1.12297006.
Set JAVA_HOME, ANDROID_HOME and ANDROID_NDK_HOME for nondefault locations.

```sh
mac-queue build -- bash apps/android/native.sh
```

The result is `output/mobile/CBB-Dynasty.apk`. Keep the local signing key
and password under `~/.android/cbb-dynasty` private and backed up. Updates
must use the same key. The package contains the renderer and native library,
never a dynasty.

## Mac transfer helper

To create an export from a laptop save, run the first command. To play an
export and write a return copy, use the second with a compatible packaged Mac
build. The helper uses Python 3 and mac-queue.

```sh
python3 apps/android/transfer.py path/to/save.sqlite
python3 apps/android/transfer.py path/to/export.sqlite --play path/to/cbb-dynasty.app/Contents/MacOS/cbb-dynasty
```

For the Finder shortcut, put transfer.py and a copy of cbb-dynasty.app in
`~/Library/Application Support/CBB Dynasty Transfers/`. Double-click
`CBB Dynasty Transfer.command` and select a file. The original desktop profile
and any other imported profiles stay separate.
