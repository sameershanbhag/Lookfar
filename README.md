# Lookfar

A Mac menu bar app for people who look at a screen all day. It reminds you to look away every 20 minutes, nudges you to blink, and makes the screen warmer and dimmer in the evening.

Lookfar is meant to make long days easier on your eyes. It does not treat or prevent any eye condition. If your eyes hurt, see an eye doctor.

> Status: early development. Version 0.0.x only proves the build and update pipeline.

## Install

1. Download `Lookfar-X.Y.Z-arm64.dmg` from the [latest release](https://github.com/sameershanbhag/Lookfar/releases/latest).
2. Open it and drag Lookfar to Applications.
3. Open Lookfar. An eye icon appears in the menu bar.

Requires an Apple silicon Mac with macOS 15 or later. Lookfar updates itself.

## Privacy

Nothing leaves your Mac. There are no accounts and no analytics. When blink checking is on, Lookfar turns on the camera for 30 seconds at a time, counts blinks in memory, and never saves a frame.

## Development

Needs Node 22.12 or later and Xcode with Swift 6.

```sh
npm ci
npm run dev        # builds the Swift helper and the app, then starts it
npm test           # TypeScript and Swift tests
npm run dist       # local build into release/ (signed if a Developer ID identity is in your Keychain)
```

The app is Electron (TypeScript) with a small Swift helper, `native/LookfarHelper`, that does the screen, camera and monitor work. They talk over stdin/stdout, one JSON object per line; see `src/shared/protocol.ts`.

## Releasing

1. Bump `version` in `package.json` and commit.
2. `git tag vX.Y.Z && git push origin vX.Y.Z`. CI builds, signs, notarizes and uploads a draft release.
3. Install the draft's DMG and check it: `spctl -a -vvv -t install /Applications/Lookfar.app` must print `accepted` and `source=Notarized Developer ID`.
4. Publish: `gh release edit vX.Y.Z --draft=false`.

To pull back a bad release, turn it back into a draft (`gh release edit vX.Y.Z --draft=true`) and ship a fixed, higher version.

## Licence

MIT
