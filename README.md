# Granola on Linux

> This fork of [tirtha4/Granola-for-Linux](https://github.com/tirtha4/Granola-for-Linux) gathers fixes for current Granola releases (7.891, Electron 45) and current distros while they wait upstream. On top of upstream it has:
>
> - Support for Granola 7.749+, which no longer ships the source of its SQLite fork. The script builds the npm release with a patch, like upstream [#22](https://github.com/tirtha4/Granola-for-Linux/pull/22).
- Support for Granola 7.891, whose SQLite fork moved to better-sqlite3-multiple-ciphers 13.x (Node-API), from [#23](https://github.com/tirtha4/Granola-for-Linux/pull/23) without its automatic updater.
> - A clear error for Granola's stub installer, with the link to the full `.dmg`, like [#14](https://github.com/tirtha4/Granola-for-Linux/pull/14).
> - The Electron binary renamed so Granola runs as a packaged app, like [#16](https://github.com/tirtha4/Granola-for-Linux/pull/16).
> - An AppArmor profile for Ubuntu 23.10+, like [#15](https://github.com/tirtha4/Granola-for-Linux/pull/15).
> - A fix for the meeting indicator quitting the app on Wayland. [#17](https://github.com/tirtha4/Granola-for-Linux/pull/17) found the cause.
> - System audio capture through Chromium's loopback, from [#19](https://github.com/tirtha4/Granola-for-Linux/pull/19) without its setuid sandbox part.
> - `npm exec` instead of `npx`, from [#12](https://github.com/tirtha4/Granola-for-Linux/pull/12), and Electron checksum verification, from [#1](https://github.com/tirtha4/Granola-for-Linux/pull/1).
- npm only installs build tools (node-gyp, node-addon-api) published at least 7 days ago, the idea of [#18](https://github.com/tirtha4/Granola-for-Linux/pull/18) using `--before` so it works on any npm.
- The compiler search finds `g++-16` and later, and the desktop entry has a single main category, from [#2](https://github.com/tirtha4/Granola-for-Linux/pull/2).
- Untested arm64 support: the script picks the arm64 Electron and 7-Zip builds, from [#10](https://github.com/tirtha4/Granola-for-Linux/pull/10), and turns the meeting indicator's drag addon (x64 only) into a no-op there, the idea of [#11](https://github.com/tirtha4/Granola-for-Linux/pull/11).
- Granola's real app icon for the launcher instead of the black wordmark, from [#8](https://github.com/tirtha4/Granola-for-Linux/pull/8), and a white tray icon (Granola's macOS menu-bar template, inverted at build time) so it shows on dark panels.
- "Open Granola when you log in" works: Electron's login-item API does nothing on Linux, so a small entry-point shim backs it with `~/.config/autostart/granola.desktop`.

[Granola](https://www.granola.ai) only ships for macOS and Windows. It is an Electron app though, so the macOS `.dmg` already holds all of the app's JavaScript, which runs anywhere. It is just attached to a macOS runtime. This repo swaps in the Linux runtime and fixes what breaks. You get a real Linux app. No Wine, no VM, no emulation.

![Granola running on Linux](docs/screenshot.png)

## Run it

1. Download the full `.dmg`: `curl -fL -o Granola.dmg 'https://api.granola.ai/v1/download-latest?full_dmg=true'`. The button on [granola.ai/download](https://www.granola.ai/download) now gives a ~700 KB stub installer that only works on macOS.
2. Install what you need:
   - Debian/Ubuntu: `sudo apt install g++-11 nodejs npm python3 curl make patch`
   - Arch: `sudo pacman -S 7zip base-devel nodejs npm python curl`
   - Fedora: `sudo dnf install p7zip gcc-c++ make nodejs npm python3 curl patch`
3. Run `./granola-linux.sh Granola.dmg`
4. On Ubuntu 23.10 or newer (anywhere `kernel.apparmor_restrict_unprivileged_userns` is `1`), install the AppArmor profile once. The script prints this command if the profile is missing: `sudo install -m 644 apparmor/granola /etc/apparmor.d/granola && sudo apparmor_parser -r /etc/apparmor.d/granola`
5. Open Granola from your app menu and sign in

That is it. The script installs to `~/Applications/granola`, adds a desktop entry, registers the `granola://` sign-in handler, and tests the build before it tells you it worked. Run `./uninstall.sh` to undo it.

Set `INSTALL_DIR=` to install somewhere else. You need x86-64 or arm64 (arm64 is untested) and g++ 11 or newer.

If your distro packages a modern `7zz` (Arch's `7zip`, for example), the script uses it and skips the download from 7-zip.org entirely. Only `p7zip`-era builds are too old — see step 1 under *Build it yourself*.

Tested on:

| Distro | Granola | Electron |
|---|---|---|
| Pop!\_OS (Ubuntu 20.04 base, glibc 2.32) | 7.452.1 | 42.7.0 |
| Arch (Omarchy, glibc 2.42, gcc 16) | 7.522.2 | 42.7.0 |
| Ubuntu 26.04 (glibc 2.43, gcc 15) | 7.821.0 | 45.2.3 |
| Ubuntu 26.10 (glibc 2.44, gcc 15) | 7.891.3 | 45.5.0 |

## What works

| | |
|---|---|
| ✅ | Notes, editor, sync, AI features, and search. The core app. |
| ✅ | Sign-in with Google, Microsoft, or SSO |
| ⚠️ | Adding a second account. Reported in upstream [#6](https://github.com/tirtha4/Granola-for-Linux/pull/6) to stay on the sign-in screen; its fix is not taken here because it makes Granola accept a `granola://login-complete` link at any time. |
| ✅ | Encrypted local database that survives restarts |
| ✅ | Microphone recording |
| ✅ | Open Granola when you log in. The setting writes or removes `~/.config/autostart/granola.desktop`. On a fresh install Granola turns it on at first launch, as on macOS and Windows. |
| ✅ | Closing the window hides Granola to the tray. The script turns Granola's black macOS tray icon white so it shows on dark panels. Quit from the tray menu. On GNOME the tray needs the AppIndicator extension (Ubuntu enables it by default); without it no tray icon shows, and a closed window comes back by launching Granola again. |
| ⚠️ | System audio capture through Chromium's output loopback, so the other side of a call is transcribed too. Tested by the author of [#19](https://github.com/tirtha4/Granola-for-Linux/pull/19) on Electron 44. With Granola 7.891.3 the capture opens a live "System audio" track on PipeWire; transcribing a real call is not yet verified. |
| ⚠️ | Meeting indicator. On Wayland the script stops its drag addon from calling Xlib, which used to quit the app on click. The indicator cannot be dragged there; on X11 it can (x64 only: Granola ships no arm64 build of the drag addon). |
| ❌ | Apple Calendar (EventKit). Google and Microsoft calendars still work, since those run on the server. |
| ⚠️ | Global hotkeys. On Linux Granola registers only Alt+Space (Quick Chat), and only when its server-side `quick_chat` flag is on. Not verified to fire, on X11 or Wayland. |
| ❌ | Speaker detection through Granola's Chrome extension. The app has no Linux native-messaging host ("Native host not found" at startup); upstream [#5](https://github.com/tirtha4/Granola-for-Linux/pull/5) adds one. |
| ❌ | Auto-update. Granola's updater only handles AppImages on Linux, so it does nothing. Download the newer full `.dmg` and run the script again. |

## Build it yourself

If you would rather not run the script, the conversion takes six steps:

1. Extract the `.dmg` with a modern `7zz`. The `p7zip` in most distros cannot read its LZFSE compression.
2. Read the Electron version out of `Electron Framework.framework/.../Info.plist`, then download that exact Linux build.
3. Unzip the Linux runtime into your install folder and delete `resources/default_app.asar`.
4. Copy `app.asar`, `app.asar.unpacked`, and `icons/` from the bundle into the runtime's `resources/`. Skip every Mac binary, since they all sit behind `darwin` checks.
5. Patch `app.asar`: make the platform string report `Windows` (Granola's API returns a 500 error for `platform=linux`, so sign-in fails without this) and switch the Linux display-media fallback from a silent fake loopback source to Chromium's real `loopback` capture.
6. Rebuild `better-sqlite3-multiple-ciphers` for Linux using g++ 11 or newer. Granola's version adds an `updateHook()` that no public build has. Granola 7.452 ships the C++ source inside `app.asar.unpacked`. Granola 7.821 and later ship only the macOS binary, so the script builds the npm release with `patches/better-sqlite3-multiple-ciphers-<version>.patch`. The patch adds `updateHook()` and turns on `SQLITE_ENABLE_BYTECODE_VTAB` (Granola's query cache calls `tables_used()`). The 12.x patch (Granola 7.821) also makes the code build against V8 15 in Electron 45; 13.x (Granola 7.891) is a Node-API addon and needs no such fix, but needs `node-addon-api` and a forced build so its bundled prebuilts are not used.

The script also points `app.asar`'s entry point at `app-shim/main.js`, which backs Electron's login-item API with an XDG autostart entry before it loads Granola (`node --test tests/*.test.js` tests it). Four of those six fail with errors that do not point at the real cause. `granola-linux.sh` has the exact commands, with comments explaining each one.

## Notes

- Nothing here gets around licensing or sign-in. You use your own account and the app talks to Granola's real servers. The only patches are a platform label their API refuses to accept and a Linux audio source selection that Granola gets wrong.
- Granola's code belongs to Granola. Do not commit `app.asar` or the `.dmg`. The `.gitignore` covers both.
- System audio uses Chromium's loopback of the default output. Chromium lowers that monitor's capture volume on PipeWire, so the launcher watches for new capture streams and restores it while Granola runs (using `pactl`, or `wpctl`/`pw-cli` when `pactl` is not installed). Without `pactl` (Debian/Ubuntu package `pulseaudio-utils`), it polls once a second.
- Running the script again is safe. It wipes and rebuilds the install folder and leaves your notes in `~/.config/Granola` alone.
- `./uninstall.sh --purge` also removes the local notes cache and login.
