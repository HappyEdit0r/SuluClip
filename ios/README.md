# SULUBOT for iPhone

The real SULUBOT website as an iPhone app, full screen. iPhone only, iOS 17 or newer. It has no data of its own: everything comes from the website in `SULUBOT/Links.swift`.

- **Sign-in:** the website's own form. You stay signed in when the app is closed, for as long as the website allows (30 days unless its settings say otherwise).
- **Google sign-in opens in Safari,** because Google blocks it inside apps. It signs you in to Safari, not to the app.
- **Other websites open in Safari.** Only the SULUBOT website stays in the app.
- **Uploads** come from Photos or Files. Keep the app open until an upload is done; the screen stays on by itself.
- **Downloaded clips** can go to Photos, or anywhere with Share.
- **Pull down** to refresh. If something is uploading or not saved yet, the app asks first.

## Make a build

Nothing here needs a Mac. GitHub builds it (`.github/workflows/ios.yml`).

| To | Do |
| --- | --- |
| Test a change, no upload | push to the branch `ios-testflight` |
| Send a version to TestFlight | make a tag such as `ios-1.0.0` on that branch |

The tag is the version. The build number goes up by itself every time. Pull requests never start it.

## Set up once

1. In App Store Connect, make the app with the bundle ID `com.hxppy.sulubot`.
2. In App Store Connect: Users and Access, Integrations, Team Keys. Make a key with the **Admin** role. Xcode can't sign with a smaller role.
3. On GitHub: Settings, Secrets and variables, Actions. Add `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (everything in the .p8 file) and `APPLE_TEAM_ID`.
4. In App Store Connect, TestFlight: make an internal testing group and add yourself.

Never put a key in a file or a chat. The logs of this repository are public, so the scripts show no keys and no names.

## Xcode

Apple wants Xcode 26 or newer, and from April 2027 the iOS 27 SDK (Xcode 27). The workflow uses GitHub's `macos-26-intel` Mac, which has Xcode 26. Before April 2027, change it to `xcode-27` in both places in `.github/workflows/ios.yml`. (On 1 January 2027 no `xcode-27` or `macos-26` Mac was free: GitHub gave up after 15 minutes, before anything ran.)

## What is where

| File | What it does |
| --- | --- |
| `SULUBOT/Links.swift` | the website's address, and which links open where |
| `SULUBOT/WebModel.swift` | the web page, downloads, refreshing, errors |
| `SULUBOT/MainView.swift` | the loading, "No internet" and download screens |
| `SULUBOT/PageScript.swift` | sees a pull to refresh and a running upload inside the page |
| `SULUBOT/PhotoSaver.swift` | saves a clip to Photos |
| `SULUBOTTests`, `SULUBOTUITests` | the tests; they use a SuluClip of their own (`ci/test_site.py`), never the real website |
| `ci/` | checks the finished app, signs it, uploads it, waits for Apple |
