# Keystep

Record a keybind sequence at full speed, then replay it in **slow motion** on your **NohBoard layout**, so you can
show someone exactly what your hands did. Made for explaining movement tech you can't do slowly on purpose.

- **Record from in game**: press **F8** (rebindable), do the move, press F8 again. Keystep trims the clip to the action
  (250 ms lead-in, 400 ms tail). The hotkey itself never shows up in the clip, and clicks inside Keystep are left out.
- **Replay** at 0.1x / 0.25x / 0.5x / 1x, loop, scrub the timeline, or **step one press/release at a time**.
  The readout shows what's held ("Shift + Ctrl + Space + W") and the gap ("Space, 180 ms after Ctrl").
- **Your overlay**: draws whatever NohBoard has loaded (right now `joao7yt / fps / normal-black_normal-white`), with
  the same key images, the mouse picture and the mouse speed circle. Pick another layout/style in Settings.
- **Overlay window** (header button or `O`): a borderless window on NohBoard's green background, for OBS
  (Window Capture + chroma key, same as NohBoard). It shows live input, and switches to the replay while you play,
  scrub or step; it goes back to live when the clip ends or you press Esc.
- **Export video** (player `...` menu): from the playhead (or any range), at any speed, dark or green-screen background,
  60 fps MP4 into `Videos\Keystep`. Also scriptable: `KS_EXPORT=<json> electron .` with `{ id, from, to, speed, bg }` (ms).
- **Copy as text** (right-click a recording): every press/release with millisecond timing, for Discord.
- **Movement shorthand**: `node tools\decode-pattern.js <recording.json>` prints the clip as WASD held-sets
  (`a, aw, awd, wd, d, ds, ...`) with jump/crouch/scroll markers and a timed table. Write-ups live in `patterns\`.

## Run

```powershell
cd C:\Code\apps\keystep
pnpm install
pnpm start
```

If `electron.exe` is missing after install (install scripts blocked): `node node_modules/electron/install.js`.

The input reader `helper\keystep-input.exe` is built automatically on first start from `helper\RawInput.cs` with the
C# compiler that ships with Windows (`pnpm run build-helper` to rebuild by hand). It isn't committed.

## How it works

| Piece | What |
|---|---|
| `helper\RawInput.cs` | Windows Raw Input (`RIDEV_INPUTSINK`) on a message-only window. Passive: reads keys, mouse buttons, wheel and raw mouse movement, prints one line per event. No hooks, nothing injected into games |
| `main.js` | runs the helper, recording + trimming, recordings as JSON in `%APPDATA%\keystep\recordings`, reads the NohBoard layout from `%LOCALAPPDATA%\Programs\NohBoard`, owns the app + overlay windows |
| `renderer\nohboard.js` | draws a NohBoard `keyboard.json` + `.style` (per-key loose/pressed images, text, mouse speed circle) |
| `renderer\clip.js` | replay model: press intervals per input, mouse-movement prefix sums, live state |
| `renderer\app.js`, `settings.js` | the app (Kainz Code UI kit in `renderer\kit`) |
| `renderer\overlay.*` | the OBS overlay window |

Recordings: `{ v, id, name, created, duration, events: [[type, ms, a, b]] }` with `k` key (VK code, down),
`b` mouse button (0 L, 1 R, 2 M, 3 back, 4 forward), `w` wheel (+1 up / -1 down), `m` mouse move (dx, dy).

## Status

v0.1.0, 2026-12-03. Recording, trimming, replay, stepping, timeline, overlay window, NohBoard layouts, themes all
work. Tested with an offscreen screenshot harness and live input on the desktop; **not yet tested inside a game**.

## Unfinished / ideas

- Not tested in Apex yet: raw input should see everything NohBoard sees, but check the mouse circle in game.
- NohBoard's "Razer Blackwidow" font isn't installed, so text uses Microsoft Sans Serif (same as NohBoard falls back to).
- Wheel presses are shown for NohBoard's ScrollHold (50 ms) of clip time, so they stretch in slow motion on purpose.
