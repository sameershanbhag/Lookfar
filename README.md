# Lookfar

A Mac menu bar app for people who look at a screen all day. It reminds you to look away every 20 minutes, nudges you to blink, and makes the screen warmer and dimmer in the evening.

Lookfar is meant to make long days easier on your eyes. It does not treat or prevent any eye condition. If your eyes hurt, see an eye doctor.

> Status: early releases (0.0.x). An installed copy updates itself when a new version is published.

## What it does

- **20-20-20 breaks.** Every 20 minutes at the screen, a soft overlay asks you to look at something 20 feet (6 m) away for 20 seconds. Snooze or skip it with Esc. Stepping away for 5 minutes, locking the screen or sleeping the Mac resets the timer.
- **Blink check.** Every 10 minutes of use, Lookfar watches for 30 seconds through the camera and counts your blinks. If you blink less than 10 times a minute, a small reminder appears. "Count My Blinks for 60 Seconds" in the menu runs a check on demand.
- **Screen.** Warm the colors, dim the picture below the lowest backlight level, lower contrast or go grayscale. In the evening (19:00 to 07:00 by default) the screen warms up over a minute. Quitting Lookfar always puts the colors back.
- **Monitor brightness.** On external monitors that support DDC/CI, Lookfar can set the monitor's own backlight. Run "Test Monitor Brightness Control…" from the menu once to find out whether yours does.
- **Stats.** Breaks taken and skipped, and your blink rate, for the last 7 days.

Every setting is in Lookfar → Settings.

## Install

1. Download `Lookfar-X.Y.Z-arm64.dmg` from the [latest release](https://github.com/sameershanbhag/Lookfar/releases/latest).
2. Open it and drag Lookfar to Applications.
3. Open Lookfar. An eye icon appears in the menu bar.

Requires an Apple silicon Mac with macOS 15 or later. Lookfar updates itself.

## Privacy

Nothing leaves your Mac. There are no accounts and no analytics. When blink checking is on, Lookfar turns on the camera for 30 seconds at a time, counts blinks in memory, and never saves a frame. Break and blink counts are kept in `~/Library/Application Support/Lookfar/events.jsonl` for 90 days. Each blink check also saves its eye-openness numbers (no images) in `~/Library/Logs/Lookfar/blink-traces`, the newest 40 only, so blink counting can be tuned; delete the folder at any time.

## Development

Needs Node 22.12 or later and Xcode with Swift 6.

```sh
npm ci
npm run dev        # builds the Swift helper and the app, then starts it
npm test           # TypeScript and Swift tests
npm run dist       # local build into release/ (signed if a Developer ID identity is in your Keychain)
```

The app is Electron (TypeScript) with a small Swift helper, `native/LookfarHelper`, that does the screen, camera and monitor work. They talk over stdin/stdout, one JSON object per line; see `src/shared/protocol.ts`. Grayscale and monitor brightness use undocumented macOS calls, which is why Lookfar is not on the Mac App Store; if a macOS update removes them, those two features turn themselves off.

Development runs keep their settings and stats in `~/Library/Application Support/Lookfar Dev`, away from an installed copy. To render a page without clicking through the menu:

```sh
LOOKFAR_DEBUG_ACTION=stats LOOKFAR_CAPTURE_DIR=/tmp/lookfar-shots npx electron .
# actions: break, nudge, settings, stats; LOOKFAR_DEBUG_THEME=light|dark forces the appearance
```

## Releasing

1. Bump `version` in `package.json` and commit.
2. `git tag vX.Y.Z && git push origin vX.Y.Z`. CI builds, signs, notarizes and uploads a draft release.
3. Install the draft's DMG and check it: `spctl -a -vvv -t install /Applications/Lookfar.app` must print `accepted` and `source=Notarized Developer ID`.
4. Publish: `gh release edit vX.Y.Z --draft=false`.

To pull back a bad release, turn it back into a draft (`gh release edit vX.Y.Z --draft=true`) and ship a fixed, higher version.

## Licence

MIT
