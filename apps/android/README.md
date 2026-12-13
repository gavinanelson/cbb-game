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

**Recruiting** opens **Targets**. Check projected openings, position needs
and the available NIL budget. Use **Class** to search by name, region, rank
or playing style across all four pools. Tap **You** to sort by your school's
standing or **Pts** to sort by attention spent this week. Tap again to reverse.

1. Open a recruit and tap **Add to targets**. Check the signing week.
   **Next step** suggests a move, with a short reason. Tap it or choose
   another action from the list below it.
2. Spend five attention points on **Scout** to see all three priorities and
   how your program fits them.
3. Tap **Pitch** to choose a focus, a coach and an amount of attention.
   Points are shared across your targets and reset each week.
4. Schedule a **Visit** before signing. Return to **Visits** to complete
   it when due, or cancel to free up the slot.
5. Set up the budget if prompted. Tap **Make offer**. Adjust annual NIL
   with the 1k and 10k controls, or drag the slider. **Reset** restores
   the opening amount. Choose a role and tap minus or plus for minutes.
   Tap **Review offer** to check the terms before sending. Track offers
   in **Offers** and commitments in **Commits**.
6. During the season, advance the calendar. In the offseason use **Advance
   recruiting week** when available. Open **Review** to see changes to your
   standing and each recruit's decision. Reassign attention for the next week.

If an older save advanced past signing without processing decisions, those
open races can continue through the regular season. Offers already charged
by the older app show the guarantee year. They cannot be withdrawn or
charged a second time against next year's budget.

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
