# Private updates through Google Play

The Android game stays offline. Google Play handles downloads for the Google
accounts on the internal tester list. Keep the game installed. Uninstalling
erases the dynasties on the device.

## First phone update

1. Finish any live game. In **Menu → Export dynasty**, save each dynasty
   you care about outside the app. Check the export opens on a separate
   test installation. Keep the phone copy.
2. The owner completes [Play Console registration](https://play.google.com/console/signup)
   and verification, then creates CBB Dynasty as a free game with US English
   as the default language. Use **Testing → Internal testing**. Add only the
   phone's Google account to the tester list.
3. During [Play App Signing setup](https://developer.android.com/studio/publish/app-signing),
   choose to supply the **existing app signing key**. Use the console's
   PEPK download and encryption key with the existing Mac keystore
   `~/.android/cbb-dynasty/signing.p12`, alias `cbb`. Follow the account's
   prompts and keep private inputs out of the shell history, logs and repository.
   Supply only the encrypted export to Google. The certificate SHA-256 must
   match the installed APK. Stop on a mismatch or a request to uninstall.
4. Register the **separate upload certificate** from
   `output/play/upload_certificate.pem`. Upload the signed
   `output/mobile/CBB-Dynasty.aab` as the first internal release.
   Confirm that Play shows distinct app signing and upload certificates.
   Check the package is `game.cbb.dynasty` and the build number exceeds
   the installed one. Roll out to internal testers only.
5. Open the opt-in link with the tester account on the phone. Join the
   test, open the Play listing, accept the update and enable automatic
   updates. Check **Menu → What’s new**, the school, day, record and most
   recent result. Fully close and reopen offline. Before enabling automation,
   also confirm the test track is active in Play Console.

The [first install needs a Play library association](https://developer.android.com/google/play/app-updates). A sideload alone does
not establish one. If Play doesn't offer the update, check account, tester
enrollment, version and certificate before proceeding. Play schedules
automatic downloads. For immediate testing use **Update** on the listing.

## Build the first bundle on the Mac

Use the [Android build prerequisites](README.md#build-on-the-mac). The
upload keystore lives in `~/.android/cbb-dynasty/upload/` as `upload.p12`
(alias `upload`) with a separate `password` file. Keep a secure backup.
The publisher never needs the private app signing key.

Choose a code above the sideload APK, the installed build and every prior
Play upload. The example uses 20 to cover APK 16 and local test builds
through 19. Keep bootstrap codes below 1000 for the automated sequence.

```sh
mac-queue status
mac-queue storage
mac-queue build -- bash -ec '
  export CARGO_TARGET_DIR="$CBB_SCRATCH/target"
  CBB_PLAY_BUNDLE=1 CBB_VERSION_CODE=20 bash apps/android/native.sh
  bash apps/android/sign-bundle.sh
'
```

To re-export the public upload certificate on the Mac, run

```sh
mkdir -p output/play
keys="$HOME/.android/cbb-dynasty/upload"
/opt/homebrew/opt/openjdk@17/bin/keytool -exportcert -rfc -alias upload \
  -keystore "$keys/upload.p12" -storepass:file "$keys/password" \
  -file output/play/upload_certificate.pem
```

## Connect the publisher once

Keep the repository variable `PLAY_INTERNAL_ENABLED=false` during setup.
Restrict the GitHub environment `play-internal` to the main branch. Set the
environment secrets `PLAY_UPLOAD_KEY` (base64 of upload.p12) and
`PLAY_UPLOAD_PASSWORD`. Never put the app signing key or a service account
key in GitHub.

Use a dedicated Google Cloud project. The following one-time setup uses
[Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines)
to issue short-lived credentials only to this repository's protected job.
Run from the repository with an authenticated Cloud CLI and PROJECT set to
the dedicated project ID.

```sh
set -eu
number=$(gcloud projects describe "${PROJECT:?}" --format='value(projectNumber)')
repo=$(gh api repos/gavinanelson/cbb-game --jq .id)
owner=$(gh api repos/gavinanelson/cbb-game --jq .owner.id)
publisher="cbb-play@$PROJECT.iam.gserviceaccount.com"
pool="projects/$number/locations/global/workloadIdentityPools/cbb-play"
gcloud services enable androidpublisher.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com --project="$PROJECT"
gcloud iam service-accounts create cbb-play --project="$PROJECT"
gcloud iam workload-identity-pools create cbb-play --location=global --project="$PROJECT"
gcloud iam workload-identity-pools providers create-oidc github \
  --project="$PROJECT" --location=global --workload-identity-pool=cbb-play \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="assertion.repository_owner_id=='$owner' && assertion.repository_id=='$repo' && assertion.ref=='refs/heads/main' && assertion.environment=='play-internal' && assertion.workflow_ref=='gavinanelson/cbb-game/.github/workflows/play-internal.yml@refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$publisher" --project="$PROJECT" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/$pool/attribute.repository_id/$repo"
gh variable set PLAY_PROVIDER -e play-internal --body "$pool/providers/github"
gh variable set PLAY_PUBLISHER -e play-internal --body "$publisher"
```

In Play Console, invite the publisher service account with access only to
CBB Dynasty. Grant app read access and **Release apps to testing tracks**.
Leave production, financial and tester administration access off. After
human review, the first verified phone update and the service account
grant, set `gh variable set PLAY_INTERNAL_ENABLED --body true`.

## Later releases and recovery

Batch changes until Gavin requests a [phone update](../../docs/AGENT_GIT_WORKFLOW.md#phone-updates).
Include [the notes](whats-new.txt) in review for the wave. The phone and
Play use the same text, limited to 500 characters. Merges alone do not
start a Play build.

After verifying the requested wave, open **Actions → Android internal
testing → Run workflow** on `main`. Enter the full commit SHA pinned for
that update. The [Android workflow](../../.github/workflows/play-internal.yml)
requires a successful push verification for that exact revision and
rechecks main before signing. If main moves, stop and review the cutoff
before retrying. Never substitute a newer commit automatically.

The version code is 1000 plus the workflow run number. A rerun keeps its
code. Keep this workflow filename stable.

The publisher checks the existing internal test, uploaded version and
SHA-256, then validates the edit before committing. Never promote this
test to production. Confirm the first automated update on the actual
phone and compare the same saved dynasty again.

To pause future uploads set `gh variable set PLAY_INTERNAL_ENABLED --body false`.
Check any in-flight publish job and Play Console before retrying. If a bad
build shipped, revert the faulty change through review and release a higher
version with compatible save handling. Never uninstall or force a downgrade.
