# Production signing (owner custody)

The release keystore is **never** created, held, or committed by the build agent.
You generate it once, keep it private, and the build picks it up locally/CI from
files or environment variables that stay out of git. Without it, builds remain
debug-signed and are clearly not production.

## 1. Generate your keystore (once, keep it safe forever)

Losing this file or its passwords means you can never ship an update to the same
app listing. Back it up securely (password manager / offline copy).

```bash
keytool -genkeypair -v \
  -keystore fitcoach-release.jks \
  -alias fitcoach \
  -keyalg RSA -keysize 4096 -validity 10000
# You will be prompted for a store password, a key password, and a distinguished name.
```

## 2. Point the build at it (never committed)

Create `android/keystore.properties` (git-ignored) — **or** set the matching
`FITCOACH_*` environment variables in CI's secret store:

```properties
storeFile=/absolute/path/to/fitcoach-release.jks
storePassword=••••••
keyAlias=fitcoach
keyPassword=••••••
```

| properties key | environment variable |
|----------------|----------------------|
| storeFile      | FITCOACH_KEYSTORE |
| storePassword  | FITCOACH_KEYSTORE_PASSWORD |
| keyAlias       | FITCOACH_KEY_ALIAS |
| keyPassword    | FITCOACH_KEY_PASSWORD |

`android/app/build.gradle` activates the `release` signing config only when all of
these resolve and the keystore file exists; otherwise the release build is left
unsigned/debug. No secret ever enters the repository.

## 3. Build a signed release

```bash
npm run build:web && npx cap copy android
cd android && ./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk  (signed with YOUR key)
```

Verify:

```bash
$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs \
  android/app/build/outputs/apk/release/app-release.apk
```

The certificate DN must be **yours**, not `CN=Android Debug`.

## Why the agent can't do this for you

A release key is an identity credential. If the build agent generated or stored it,
anyone with repo/CI access could sign binaries as you. Custody has to stay with the
owner — so this is the one step that is yours to run.
