# Falling Leaf

A small, calm game (Godot 4.8). The leaf lets go of little cubes, tip first, slowly and then more
often. Sweep the cursor's ring over a cube before it fades: the cube goes home and that part of the
leaf is whole again. Missed cubes are gone. A round lasts about 90 seconds and ends with the share of
the leaf you saved.

## Run

    godot --path .

On a fresh copy, import the assets once first: `godot --headless --path . --import`.

## Lighter build

    tools/build_desktop.sh && build/falling-leaf

Exports with Godot's official release template (no custom engine build) and starts it with
`MALLOC_ARENA_MAX=2`. It needs `linux_release.x86_64` from the official export templates of the same
Godot version (check the download against `SHA512-SUMS.txt` of the release) in
`~/.local/share/godot/export_templates/<version>/`.

The game uses the Compatibility (OpenGL) renderer. `srgb.gdshaderinc` keeps its picture the same as
under Forward+. `tools/mem.sh` measures memory and CPU without showing a window.

## Web version

A Three.js port of the same game in `web/`, about 1.4 MB to download. It needs Node and npm to build
and `rustc` for the local server.

    tools/build_web.sh       # into build/web, prints the download size
    tools/serve.sh           # http://127.0.0.1:8060/

Any static host can serve `build/web`. Differences from the desktop game: there is no Quit button;
sound starts with the first click, touch or key; on touch screens you drag a finger (cubes are caught
while it is down, with a catching radius of at least 28 screen pixels) and Pause, Sound and Calm motion
are buttons.

Tests run in a headless Chromium (`CHROMIUM=<binary>`, by default the one Playwright downloaded):

    node tools/web_replay.mjs replay   # the same scripted round as tools/run.sh, frames in out/web
    node tools/web_replay.mjs input    # clicks, keys, audio and window sizes
    node tools/web_replay.mjs touch    # a phone screen with finger input

After changing the leaf, its texture or the sounds, run `tools/bake_web.sh` (needs Godot and ffmpeg).

## Controls

| Input | Effect |
|---|---|
| Mouse (just move, no click) | catch cubes |
| Click | menu buttons |
| R | restart the round |
| Esc | pause / resume |
| M | mute |
| C | calm the camera and leaf motion (press again to undo) |

When a round is played again (R, "Play again", or "Begin" after returning to the menu) the leaf comes
apart into cubes tip first and is rebuilt from the stem, in about 4 seconds. Press R or click once more
to skip it.

## Replay (automated test)

Runs inside a virtual Wayland compositor (`kwin_wayland --virtual`), so no window appears. Needs Linux
with KWin.

    tools/shot.sh                 # frames 60, 150, 2700 and the end screen, into out/
    tools/shot.sh 60,800          # chosen frames
    tools/run.sh                  # one full round without dumps, log in out/run.log
    REALTIME=1 tools/run.sh       # with the 60 FPS cap, to measure load
    MOVIE=1 tools/run.sh          # record video and sound to out/movie.avi (hundreds of MB)

Settings are environment variables:

| Variable | Meaning |
|---|---|
| `DAUN_POINTER` | `bot` (default) or a path `frame:x,y;...` with x,y as 0..1 of the window |
| `DAUN_BOT` | `speed_px_per_second,reaction_seconds` (default `450,0.6`) |
| `DAUN_EVENTS` | for example `90:play,600:pause,660:resume,700:mute,900:restart,6900:menu,7000:click@180/345,7100:key@Escape` |
| `DAUN_SHOTS` | frames to save, `end` = 4 seconds after the round is over |
| `DAUN_SEED` | random seed (default 1, the same as normal play) |
| `DAUN_QUIT`, `DAUN_OUT` | frame to stop at, output folder |

## Assets and credits

- Leaf: `assets/leaf.glb`, exported from a Blender model (`tools/export_leaf.js`), texture `assets/leaf.png`.
- Piano: **Salamander Grand Piano V3** by **Alexander Holm**, licensed
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Source:
  <https://archive.org/details/SalamanderGrandPianoV3>, FLAC files from
  <https://github.com/sfzinstruments/SalamanderGrandPiano>. Changes: trimmed, faded, converted to Ogg,
  pitch-shifted by at most one tone, and arranged into the backing loop `bgm.ogg`
  (`tools/make_audio.sh`). The web version re-encodes these files to AAC.
- Font (web version): Open Sans SemiBold, the Godot engine's default font, SIL Open Font License 1.1.
- Web library: [three.js](https://threejs.org), MIT License.
