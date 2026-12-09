# Neon Genesis Evangelion: Girlfriend of Steel — Special Edition (Web Port)

A zero-dependency browser port of **Neon Genesis Evangelion: Girlfriend of Steel Special Edition (2006)** with live **English (2006 SE)**, **Russian (1997 patch bitmaps; the scenes new in the 2006 SE are skipped)**, and **Japanese (original script text)** switching.

## Play

**Play it at [ayanami.date](https://ayanami.date).** There is nothing to download or install, and no copy of the game is needed: the site serves the port together with the game's pictures, sound and scripts. It plays in a desktop browser and on phones and tablets, where every control has a gesture ([Controls](#controls)).

The page opens on three tabs: `About` (what the port is, what it adds and how it is built), `Download` (the port as an app for [Windows](https://github.com/waifwu/Eva/releases/latest/download/GirlfriendOfSteel-Setup.exe) for [macOS](https://github.com/waifwu/Eva/releases/latest/download/GirlfriendOfSteel.dmg) and for [Android](https://github.com/waifwu/Eva/releases/latest/download/GirlfriendOfSteel.apk), each the whole game in one file that plays without a connection; the apps themselves have no such tab) and `Play`, where you pick the language and press `Start`. The page, and the apps with it, opens in Russian or Japanese on a device set to that language and in English on any other; a language picked on the page is kept from then on. `#about`, `#download` and `#play` at the end of the address open a tab directly. Saves and settings are kept in the browser; the Pause Panel exports saves to a file and imports them again, to move them to another browser.

## Controls
- **Click / `Space` / `Enter`**: Advance dialogue or skip wait
- **`Ctrl`** (held): Skip, for as long as it is held; the voice keeps in step, so the scene goes on from where it was let go
- **`Esc`** (or the `PAUSE` tab that comes down when the pointer is at the top edge of the picture): open the Pause Panel (pauses timer & voice playback). Right click or `Esc` goes back; `RETURN` resumes. The Pause Panel is there in the game only: on the title screen, its settings and album, and on the save panel, `Esc` goes back like a right click
- **Right click**: Back (the Pause Panel, menus, the album, the save panel, an album picture)
- **Wheel**: Scroll a list; on an album picture, zoom in and out about the pointer
- **Middle button**: On an album picture, the whole picture again
- **`Alt`+`Enter`**: Toggle full screen
- **`L`**: Cycle subtitle & UI language live (`EN` → `RU` → `日本語`)
- **Leaving the tab** (another tab, the window minimised, the phone locked): in a scene the Pause Panel comes up and the game waits there; all sound, the music too, stops until you are back, and the opening movie stops where it is

On a touch screen every one of these has a gesture ([public/js/main.js](public/js/main.js), `bindEvents`):
- **Tap**: a click; the next line, or the button under the finger
- **Swipe down** anywhere, or the **`PAUSE` tab**: open the Pause Panel, in a scene, as `Esc` does. A tap at the top right corner of the picture brings the tab down (the line stays where it is), a tap on it opens the panel, and a tap anywhere else sends it back up
- **Touch and hold** (half a second): back, as a right click, wherever a right click goes back; the phone gives a short buzz where the browser allows it. Held still on a scroll arrow or bar, it keeps scrolling, as the held mouse button does
- **Two fingers held**: Skip, as `Ctrl` held; it stops when a finger lifts
- **Drag**: a volume gauge or a scroll bar's thumb follows the finger, as with the mouse button held; on a list (the save panel, the Pause Panel's pages, the flowchart) the list moves with the finger; on an album picture, the picture moves
- **Pinch** on an album picture: zoom in and out about the fingers, a wheel step at a time; two fingers dragged move it; a **two-finger tap** shows the whole picture again, as the middle button does
- **Language and full screen**: in the Pause Panel and the title screen's settings, in place of `L` and `Alt`+`Enter`

While a finger is in use, small targets take a finger-sized area: the album's close button is drawn twice the size, and the exploration bar's System and Reset buttons, menu rows, the Pause Panel's tab, rows and scroll bars, and the save panel's scroll arrows and bar all take a wider touch. The hints in the Pause Panel and under an album picture name the gestures in place of the mouse buttons. Moving a mouse puts everything back to the mouse sizes.

On a phone or tablet, Start on the Play tab takes the whole screen and turns it to landscape where the browser allows both (Android). If the phone drops out of full screen (another app, the back gesture), the next touch takes it back, unless Full Screen is turned off in Visual Settings or the Pause Panel. Where the screen stays upright (iPhone Safari allows neither), the game is drawn turned a quarter, so it is landscape whichever way the phone is held ([public/js/orientation.js](public/js/orientation.js)).

## Run It Yourself

To work on the port, or to play from your own copy of the game, run the port's server on your computer: it reads the game's files from a copy of the 2006 Special Edition.

### Requirements

- **Node.js 20+** (zero npm packages required — uses Node built-ins only)
- A local copy of the **2006 Special Edition** game folder (containing `text.idx`/`text.lb5`, `eve2048.*`, `eve1024.*`, `event.*`, `face1024.*`, `film2048.*`, `film1024.*`, `textbmp.*`, `bg02.*`, `music.*`, `se.*`, `voice.*`, etc.; `music`, `se` and `voice` may be replaced by a smaller converted copy, `eve1024` and `event` by a trimmed one, and every picture set by a lossless WebP copy, see [Smaller Sound](#smaller-sound-optional) and [Smaller Pictures](#smaller-pictures-optional); `face.*` and `face512.*` are not read) placed in either:
  - `./game-data/` inside this repo,
  - `~/Downloads/Neon Genesis Evangelion Girlfriend of Steel Special Edition/`, or
  - any directory pointed to by `GOS_SE_DIR`.

### Quick Start

```bash
npm start
```

Or with a custom game directory / port:

```bash
GOS_SE_DIR="/path/to/Neon Genesis Evangelion Girlfriend of Steel Special Edition" PORT=5173 npm start
```

Then open **http://127.0.0.1:5173/** in your browser: the same page as on the site, reading the game from your copy.

### Smaller Sound (optional)

The game's sound is plain WAV: `voice`, `music` and `se` take 2.2 GB of the 4.6 GB the port reads. One command converts it into a `sound` folder of about 0.2 GB that the port then plays instead (it needs [ffmpeg](https://ffmpeg.org/) built with libopus):

```bash
npm run convert-sound
```

It reads the game folder the port uses (`GOS_SE_DIR` as above) and writes `sound/` inside it; `-- --out <folder>` writes elsewhere, and the port then needs `GOS_SOUND_DIR=<folder>`. Voice and music become Opus in WebM (96 and 160 kbit/s); the sound effects, which hold the looping ambients, become FLAC, which is lossless, so a loop has no seam. Lines are timed against the voice by the clock, so every file is decoded once it is written and checked to be as long as its WAV, to within half a tick of the script's 10 ms stopwatch. Nothing is deleted: once it has finished, `music.idx`, `music.bin`, `se.idx`, `se.bin`, `voice.idx` and `voice.bin` are no longer needed and may be removed by hand. A run that is stopped can be started again; the folder is used only once all of it has been converted.

### Smaller Pictures (optional)

The port always shows the largest pictures, films and faces the game has: the 1894 x 1024 pictures (`eve2048`) where it has them, the 1024-wide ones (`eve1024`) and then the 740-wide ones (`event`) where it does not, and the 455 x 512 faces (`face1024`). System Settings has no texture sizes or resolution to choose (see below for its row). Most of `eve1024` and `event` are smaller copies of pictures `eve2048` holds, so one command trims the two from 1.1 GB to 0.3 GB, into a `pictures` folder the port then reads instead:

```bash
npm run trim-pictures
```

It keeps the pictures and films the larger sets lack, the title screen's pictures (which come from the 740-wide set, with a soft-edged mask) and the masks the scripts lay over pictures, each looked for next to its picture. Then it makes every lookup again on the copy, and the folder is used only if each finds the same picture, byte for byte, as in the game's own sets. It reads the game folder the port uses and writes `pictures/` inside it; `-- --out <folder>` writes elsewhere, and the port then needs `GOS_PICTURE_DIR=<folder>`. Nothing is deleted: once it has finished, `eve1024.idx`, `eve1024.lb5`, `event.idx` and `event.lb5` are no longer needed and may be removed by hand, as may `face.idx`, `face.lb5`, `face512.idx` and `face512.lb5`, which the port does not read at all.

Then a second command converts every picture set the port reads (the pictures, films, faces, line pictures and menu art) to lossless WebP, which keeps every pixel as it is, into a `webp` folder the port then reads instead: about 1.85 GB become about 0.63 GB, in about three minutes. It needs `cwebp` and `dwebp` ([libwebp](https://developers.google.com/speed/webp/download), `brew install webp`):

```bash
npm run convert-pictures
```

Each set becomes one file of WebP pictures, with an `index.json` saying where each is. Every WebP is decoded again as it is written and must give back its picture's pixels byte for byte; then the port's every lookup of a picture, film or mask is made again on the copy, and the folder is used only if each finds the same as in the sets it was made from (the trimmed copy for `eve1024` and `event` when there is one). The port then sends each picture as it is stored instead of decoding it and making a PNG of it, and lays the scripts' masks over pictures in the page. `-- --out <folder>` writes elsewhere, and the port then needs `GOS_WEBP_DIR=<folder>`. Nothing is deleted: once it has finished, the archives it names (`textbmp`, `bg02`, `frame`, `face1024`, `eve2048`, `film1024`, `film2048`, `stafroll`, and the `pictures` folder or `eve1024` and `event`) are no longer needed and may be removed by hand; the port still reads `text.idx` and `text.lb5`.

### Put It on Cloudflare Pages

Cloudflare Pages serves files and runs no server of the port's, so one command makes a static copy of the port: the page as `public/` has it and every file the server would send it, each at an address of its own, with a `site.json` that lists them. The page finds `site.json` and fetches from those addresses ([public/js/site.js](public/js/site.js), [public/js/asset-paths.js](public/js/asset-paths.js)); served by `npm start` there is none, and it asks the server as before.

```bash
npm run build:pages
```

It needs the converted sound and the WebP pictures ([Smaller Sound](#smaller-sound-optional), [Smaller Pictures](#smaller-pictures-optional)). It reads the game folder the port uses (`GOS_SE_DIR` as above) and writes `dist/` in a few seconds: about 9,150 files, 784 MB. `-- --out <folder>` writes elsewhere; the build empties only a folder an earlier build made. It stops if the copy would not fit Pages' limits of 20,000 files of at most 25 MiB each. One picture of `eve1024`, a second `C280A1` whose name begins with a full-width letter, is left out: no address names it plainly, and the scripts use the other. Then

```bash
npm run check:pages
```

makes every lookup the page can make of a picture, film, face, line, sound or script on the copy, and checks that each finds the very file the server sends, byte for byte, or nothing where the server has nothing.

To put it up, with a Cloudflare account (Wrangler is fetched by `npx` the first time, and asks you to sign in):

```bash
npx wrangler pages deploy dist --project-name asuka
```

[wrangler.toml](wrangler.toml) names the folder and the project; the site is then at `https://<project>.pages.dev`. ayanami.date is this project, `asuka`, under a domain of its own. Use Wrangler rather than the dashboard: its drag-and-drop upload takes at most 1,000 files. The copy is static only: no Pages Functions, nothing counted against the Workers quota.

- **It is public.** The copy holds the game's pictures, sound and scripts, and once it is up anyone with the address can open it and fetch them, as anyone can on ayanami.date. Nothing here asks for a password. Cloudflare Access (Zero Trust) can put a sign-in in front of the project later, from the dashboard, with no change here. To keep search engines from listing it, add `X-Robots-Tag: noindex` for `/*` to `HEADERS` in [scripts/build-pages.mjs](scripts/build-pages.mjs).
- **Never commit `dist/`**: it is in `.gitignore`, as it holds the game's files.
- **Sound and the opening movie.** Pages may answer a request for part of a file with the whole file, as Cloudflare documents for Workers' static assets, so the copy does not rely on such requests for sound: the page fetches each sound whole and plays it from memory, and music loops and resumes after a load as it does from the server. The opening movie streams. Chrome plays it either way; Safari wants a video it can request in parts and may not play it, and the movie's end, or its failing to load, goes on to the title, as a click does.
- **On a domain of your own**, set the zone's Browser Cache TTL (Caching → Configuration) to Respect Existing Headers. Otherwise Cloudflare's default of 4 hours overrides the `max-age=0` Pages sends with the page and its scripts, and a new build reaches players who have been before only hours later. (The pictures and sound keep a day, from `HEADERS` in [scripts/build-pages.mjs](scripts/build-pages.mjs).)
- **A new build replaces the old one.** Pages keeps every deployment; a page left open on an older one may ask for a file the new one does not have.

### Build the Windows and Mac Apps

[desktop/](desktop) is the port as a desktop app, for Windows and for the Mac: one window on the same page the site serves, with the game's files inside it, so it plays without a connection. It is the static copy above in an [Electron](https://www.electronjs.org) window and changes nothing of the page: [desktop/main.mjs](desktop/main.mjs) answers the page's requests from the disk at an address of the app's own (`gos://app/`), which keeps the saves and settings the page puts in its storage from one version to the next.

The app has dependencies, as the port itself has not (Electron, electron-builder and electron-updater, from npm), and they stay in its folder. With the static copy made (`npm run build:pages`):

```bash
cd desktop
npm install
npm start
```

runs it from the folder. `npm run build:win` packs the Windows installer into `desktop/release/`, some 890 MB; it has been built on a Mac, which needs nothing more for it. It cuts the app's icon from the game's own picture of Rei first, as the page cuts its tab icon. The installer is for the person who runs it and asks for no administrator; it is not signed, so Windows shows its "unknown publisher" notice the first time. The Windows app has not been tried on Windows.

`npm run build:mac` packs the Mac app as a disk image, `desktop/release/GirlfriendOfSteel.dmg`, some 900 MB. It needs a Mac to build, and it is for Macs with Apple silicon on macOS 13 or later; there is no build for Intel Macs. It is signed with no certificate (a signature that names nobody, which an Apple silicon Mac needs before it runs anything), so macOS does not open a downloaded copy the first time ("Apple could not verify…", with `Done`): after that the player allows it once under `System Settings > Privacy & Security > Open Anyway`. The menu and the keys are the Mac's (`Ctrl+Cmd+F` for the whole screen, `Cmd+Q`). It has been built and run on one Mac (macOS 27); the notice has been seen there, `Open Anyway` has not been clicked through.

**Updates.** The app looks for a newer version of itself in this repository's [releases](https://github.com/waifwu/Eva/releases) a few seconds after it starts and every six hours, downloads it while the game goes on, and installs it when the app is closed; only the parts of the installer that changed are downloaded, for which Windows keeps a copy of the installer beside the app (some 2 GB on the disk in all). `Help > Check for Updates` asks at once and can install with a restart there and then. Saves are not touched. What the updater did is in `updater.log` in `%APPDATA%\Girlfriend of Steel Special Edition`. ([desktop/updater.mjs](desktop/updater.mjs))

The Mac app does not replace itself: macOS lets an app do that only when it is signed with an Apple developer's certificate. It asks GitHub at the same times which release is the newest, and if that is newer says so in a notice; `Help > Download Version …` then downloads the new disk image in the browser, and the player drags the app from it to Applications, over the old one. Saves are not touched. Its `updater.log` is in `~/Library/Application Support/Girlfriend of Steel Special Edition`.

To put out a version: raise `version` in [desktop/package.json](desktop/package.json), pack it, and make a release tagged `v` and that version with the three files the updater reads (the [GitHub CLI](https://cli.github.com) here). The installer has the same name in every release:

```bash
npm run build:win
npm run build:mac
gh release create v1.0.2 release/latest.yml release/GirlfriendOfSteel-Setup.exe release/GirlfriendOfSteel-Setup.exe.blockmap release/GirlfriendOfSteel.dmg ../android/app/build/outputs/apk/release/GirlfriendOfSteel.apk --title 1.0.2 --notes "What changed" --latest
```

The last two files are the Mac app and the Android app (below), which are released with it under the same version: the site's Download buttons, and the Mac and Android apps' own notices of a newer version, are links to the newest release's `GirlfriendOfSteel-Setup.exe`, `GirlfriendOfSteel.dmg` and `GirlfriendOfSteel.apk`, so every release holds all three, under those names. What packing the Mac app writes beside the disk image (`latest-mac.yml`, `GirlfriendOfSteel.dmg.blockmap`) is not uploaded: nothing reads it.

The release must be published, not a draft or a pre-release, and be the one GitHub shows as the latest; the repository must be public, as an installed app asks GitHub without signing in. Keep the older releases up: an app that updates fetches the list of its own version's parts (`GirlfriendOfSteel-Setup.exe.blockmap`) from the release it came from. A version that changes one script is a download of about 1 MB of the 890.

### Build the Android App

[android/](android) is the port as an Android app, for Android 8 and later: the same page with the game's files inside, in landscape and on the whole screen. It is the static copy above packed as the app's assets, and [MainActivity.java](android/app/src/main/java/date/ayanami/gos/MainActivity.java) answers the page's requests from them at one address that never changes (`https://appassets.androidplatform.net/`, a name Google keeps for apps that serve their own files), which keeps the saves and settings from one version to the next. It does what a browser does for the page and a bare WebView does not: the whole screen, picking and writing a save file, opening links in the phone's browser, and Back, which in the game is Esc. It is plain Java with no library but Android's own.

It needs the Android SDK (platform 36), a JDK 17 or later, and the two things made above: the static copy (`npm run build:pages`) and the icon (`npm run icon` in `desktop/`, which draws the Android icon as well). `android/local.properties` says where the SDK is (`sdk.dir=...`), unless `ANDROID_HOME` does.

```bash
cd android
./gradlew assembleDebug
```

packs `app/build/outputs/apk/debug/GirlfriendOfSteel-debug.apk`, some 790 MB, signed with the computer's own debug key: for trying it on a phone or an emulator (`adb install`), not for handing out. It has been tried in an emulator (Android 17), not yet on a phone.

**A release** is signed with a key of your own, and it must be the same key for every version: Android installs an update only over an app signed with the same key, so a lost key means every player has to uninstall, and loses their saves. Make it once and keep it, and its passwords, somewhere safe outside the source:

```bash
keytool -genkeypair -v -keystore release.keystore -alias gos -keyalg RSA -keysize 4096 -validity 36500
```

and name it in `android/keystore.properties` (kept out of the source, as `*.keystore` is):

```
storeFile=release.keystore
storePassword=...
keyAlias=gos
keyPassword=...
```

Then `./gradlew assembleRelease` packs `app/build/outputs/apk/release/GirlfriendOfSteel.apk`; without the key file it packs an unsigned one, which no phone installs. The app's version is the Windows app's, read from [desktop/package.json](desktop/package.json).

**Updates.** An app from outside a store cannot replace itself. Once a day, when it is opened, the app asks GitHub which release is the newest, and if that is newer says so, with a button that downloads the new `GirlfriendOfSteel.apk` in the phone's browser; opening the file installs it over the old one, and the saves stay. That question is all the app uses the network for.

### Verify All 62 Scripts & Decoders

```bash
npm run verify
```

## Architecture & Features
- **Direct archive streaming & on-the-fly decoding** ([server/decoders.mjs](server/decoders.mjs), [server/server.mjs](server/server.mjs)):
  - `BP3` 24-bit (`0x88888888`) and 32-bit RGBA (`0x88888899`) images (`eve1024`, `eve2048`, `event`, `face1024`, `bg02`, `frame`, `stafroll`, `textbmp`)
  - `DFS1` / `DFS0` `.ZDF` multi-frame animations (`film1024`, `film2048`, `event`)
  - pictures are sent as PNG, or as they are stored once converted to WebP ([scripts/convert-pictures.mjs](scripts/convert-pictures.mjs)); AND masks are laid over them in the page ([public/js/and-mask.js](public/js/and-mask.js))
  - 1997 Russian patch `.BP2` subtitle bitmaps (`data/ru/TEXTBMP.DAT` + `data/ru/TEXTBMP.TXT`, 2,897 entries)
  - HTTP `206 Partial Content` WAV streaming directly from `music.bin`, `se.bin`, and `voice.bin`
  - H.264/AAC opening movie (`public/movie/opening.mp4`)
- **Language Support (`EN` / `RU` / `日本語`)**:
  - **EN**: Official 2006 Special Edition subtitle bitmaps (`textbmp.lb5`, 3,424 entries).
  - **RU**: Authentic 1997 Russian patch subtitle bitmaps for all 2,821 shared dialogue occurrences (`RU · 1997 Patch`), while the scenes new in the 2006 Special Edition, which it has no lines for (`ja001`, `ja002`, `ja003`: 518 lines, and the 2 in `ava039b` that lead into `ja003`), are skipped: a load of one goes on to the scene it leads to, and a choice into one is not offered.
  - **日本語**: Original decrypted 2006 SE script text directly from `text.lb5`.
- **Full 2006 SE Engine** ([server/script-parser.mjs](server/script-parser.mjs), [public/js/vm.js](public/js/vm.js), [public/js/stage.js](public/js/stage.js), [public/js/audio.js](public/js/audio.js)):
  - Executes all 62 decrypted scripts with variables/arrays, indented `if`/`loop` blocks, `call`/`return`, Adventure Exploration (`%cmnd`), Story Choices (`%select`), HD `face1024` portraits, `%sprite` layered cel animations & AND masks, `%film` ZDF playback, `%selSpeed` camera pan & shake, the original's own title, settings, album and save scripts (tilted `bg02`/`bg03` title scene, `select02` menus, the 99-slot Save Panel and the 37-page Album Panel), and on-screen subtitles. Port extras live in the Pause Panel, drawn on the game canvas from the save panel's own artwork: Skip, quick save/load and a hint on four lamp keys, the message log, Chapter/Ending Jump, a flowchart of the story's choices, language, pacing, volume, full screen, opening-movie replay, JSON save export/import, Return to Title and Exit Game. The page has no menu bar.
  - Start page ([public/js/front.js](public/js/front.js)): a browser lets a page make sound only after a click, so instead of starting by itself as the original does, the page opens on three tabs, About, Download (not in the apps) and Play, and `Start` on Play is that click. It is dressed as the title screen (its own ground, lettering and copyright line, read from the game's files; the tabs and `Start` are the title menu's boxes with the port's orange light, and `Start` flashes as the title's buttons do) over the Pause Panel's screen (honeycomb, warning-stripe head, capitals, orange line work). Its text is set in a plain sans-serif face (Tahoma, Verdana), headings and plates included, which reads more easily than the panel's serif; only the stand-in for the logo, when the logo picture is missing, keeps the serif. About shows the Flowchart, the Hint page and the wide layout with a picture each, taken from the port in Chapters 1 and 2 ([public/img](public/img)). Its text is page text, in English, Russian and Japanese: it wraps, scrolls, the GitHub link works and the tabs, language choice and `Start` work from the keyboard. The language picked there is the game's, and once the game has been started from Play, the page opens on Play next time.
  - Chapter/Ending Jump lists only what has been played: a chapter shows once the story has been at or past it, an ending once it has been played, and the rest read "Not yet read". Saves made before this count too, and the record travels with exported saves. The "(EN)" mark on the 2006 bonus chapters (no Russian lines) shows only in Russian.
  - Flowchart (Pause Panel → `FLOWCHART`, over the whole window; right click or `Esc` goes back): the chapters from the prologue to the climax with the five choice windows between them: Asuka's quiz, the Hakone date plan (its three stops as a grid of the places, the plan picked joined up; the plan and the choice after it change the date's scenes and one before the climax), the choice about the date with Mana, the corridor's (what Shinji thinks of doing, opened from the exploration's think menu), and the climax's four answers down to the endings. The answer the game being played picked is lit as the choice window's bar is, answers picked in some other game (or whose ending has been played) are outlined, and a blinking mark shows where the game is (beside a choice whose window is open, on the line after one it has gone past). A click on a choice goes back to it with its window open; a click on a chapter or an ending played jumps there. Picks are kept in saves and in the browser and travel with exported saves; for a game played before the flowchart was there, the date plan and the choice after it are read back from the game's own variables, while the quiz and the corridor leave nothing behind and show as passed with no answer lit. The rest of the exploration parts' look/move/think menus are not on it: what is picked there is only kept for that exploration, and every way through it leads on to the same scene.
  - Hint (Pause Panel → the `HINT` lamp key; the key again, right click or `Esc` goes back): the way on from where the game is. In an exploration it lists the fewest picks that take the story on, each as the menu's button (look, talk, think, move), the item of the list it opens (East, Unit-00 Cage…) and the place it leads to, from the place the game is at; with a menu or one of its lists open it starts from there. The exploration's script is run ahead on a copy of the game's variables (lines, sounds and films passed over, nothing shown), every pick tried, so what has already been looked at or talked about counts. In a story scene it says there is nothing to pick, and at a story's choice window that any answer goes on and the flowchart shows what each changes ([public/js/hint.js](public/js/hint.js)).
  - System Settings (from the title): the port's row in place of the original's Resolution and Face Size, in the original's boxes and lists. `Volume` (voice, music and sound effects, each on a gauge like the Pause Panel's, set by a click or a drag), `Language`, `Visual Settings` (`Font`, `Full Screen`, and `Face Size`, still the game's own list with Asuka's face to judge it by) and `Game Settings` (`Dialogue Pacing`, `Layout`). They are the Pause Panel's settings, saved in the same place.
  - Wide layout (on by default; `Layout` in System Settings → Game Settings or in the Pause Panel's Settings switches back to the original's): in story scenes the picture is enlarged to the browser window, and the line, the faces and the menus stand on its bottom rows instead of in a black band under it. Title, settings, album and staff roll are drawn as in the original.
  - Font (System Settings → Visual Settings, or Pause Panel → Settings → `Font`: `Original`, `Sans-serif`, `Serif`, `Rounded`; [public/js/fonts.js](public/js/fonts.js)): `Original` keeps the game's lettering, its line pictures and its gothic face. The others letter the story's text in a face the computer already has (nothing is downloaded): the line, the Japanese line under it, the choice windows and the log. A line is set where its picture would be, at the size the pictures' letters are, broken into one or two rows between words as the pictures are, so the faces above it stay where they were; a choice too long for its window at that size is set smaller so the window stays inside the game window. Rounded is Arial Rounded, which comes in bold only and has no Cyrillic, so its English and Russian are set bold throughout (the Cyrillic from a plain sans face). English and Russian lines are pictures in the game, so their text comes from [data/lines.json](data/lines.json) (served at `/api/lines`): 3,327 English and 2,807 Russian lines read from those pictures by OCR, so a few small slips may remain, mostly in Russian. A line it does not have is shown as its picture. The panels, the title and the settings menus keep the game's look.
  - Sound goes through the Web Audio API so it stays clean in a browser: a sound that is stopped or replaced fades out over a few milliseconds instead of being cut mid-wave (which pops), volume changes and fades glide instead of stepping, and looping ambience plays from memory without the gap an `<audio>` element leaves at each repeat. Levels, fade lengths and channel behaviour are the original's.
  - In English and Russian, the game's own lettering that is part of its pictures is redrawn in the reader's language in the same colours: the lines under the title and settings menus, the album's two hints, the save slots' place names and date, and BACK on the RETURN button; the settings lists' fixed items (戻る, 大/中/小/極小) are translated too. In Russian the English of the menus and panels is translated as well: the title and settings menu buttons, the Save and Album panels' plates, the SAVE/LOAD/VOID lever caps on every frame of their animation, RETURN and DATE OF THE REAL WORLD, the album's "Animation" captions, the Pause Panel's plate, tab, lamp keys and chapter tags, and the exploration menu: смотреть, идти, говорить and думать under the buttons' Japanese (the hint's words for them) in a typewriter face like the original's look, move, talk and think, idle, lit and pressed, and СИСТЕМА, ДИСК, ПАМЯТЬ and СБРОС on its SYSTEM panel ([public/js/ui-words.js](public/js/ui-words.js), [public/js/lettering.js](public/js/lettering.js)). The title logo (新世紀エヴァンゲリオン 鋼鉄のガールフレンド 特別編) is lettered anew in the reader's language, on the title screen and on the start page: NEON GENESIS EVANGELION / GIRLFRIEND OF STEEL / SPECIAL EDITION, and in Russian ЕВАНГЕЛИОН НОВОГО ПОКОЛЕНИЯ / СТАЛЬНАЯ ПОДРУЖКА / ОСОБОЕ ИЗДАНИЕ under the logo's own NEON GENESIS EVANGELION line. It is set in a bold serif face the computer has, white with the logo's grey edge and black outline, the edition in white with the gold glow of 特別編, on pictures of the logo's size, so the title screen moves and zooms it as the original ([public/js/title-logo.js](public/js/title-logo.js)). The opening movie's logo is part of the film and stays as it is. Everything else is drawn over the original pictures at run time; Japanese keeps the original's pictures untouched. In full screen the original's strip at the top of the picture (quit, back to a window) is left out: both are in the Pause Panel.
  - What the coming lines need is fetched while the player reads ([public/js/lookahead.js](public/js/lookahead.js), [public/js/prefetch.js](public/js/prefetch.js)). The script is run ahead on a copy of its variables, through its jumps, calls and script loads, and every way a choice or the exploration menu can go; nothing is shown or played. The next 12 pictures and faces, 2 films, 4 line pictures and 8 sounds it names are fetched two at a time through the stage's own loader, so the scene finds them decoded in the cache it reads. That cache holds at most 512 MB of decoded pictures and films in all ([public/js/decoded-cache.js](public/js/decoded-cache.js)), counted at 4 bytes a pixel; past that the least recently used are let go of. The window is worked out again at each line and moves on each time the scene takes a picture it holds, so a run of pictures with no line between them stays ahead too. Sounds are fetched into the browser's cache, which the audio element then plays them from. Played through headless along two whole routes, over 99% of the pictures, faces, films, lines and sounds were asked for before the scene needed them, and about 4% of what was fetched went unused. In the browser, through a connection slowed to 150 ms a request and 4 MB/s with nothing kept in the browser's cache, all 25 pictures and films of the opening scenes were ready when the scene asked for them, in two runs; without the prefetch 23 of them kept it waiting, about 320 ms at the median and 1.3 s for the first film. Skipping through the same scenes with Ctrl held, the scene waited 6 s in all instead of 17 s.
  - Two empty waits are cut: at start-up the opening movie begins once the maker logos have faded to black (the original holds about 4 s more on black), and leaving the album brings the title back as soon as the album has slid away (the original holds 1.5 s on black).
  - Two album slips of the original are mended: the mouse wheel zooms a picture about the pointer (the original's zoom slides towards the bottom left after the first step), and clicking a locked thumbnail leaves the other thumbnails working (in the original they stop answering until the album is reopened).
  - Pacing: `Click` unless the player picks `Voice Sync`, the original's. A story scene's voice is one recording its lines are timed against, so with `Click` each line still plays to its end and the scene goes on by itself, without waiting for a click (the recording also carries the scene's footsteps, traffic and other ambience, which would fall silent in a wait); a click before the line has ended skips the rest of its voice, and the text and voice stay in step. After a click, a silent gap before the next line in which only faces open and close is skipped with it; a gap that changes the picture or runs an animation keeps its time.
  - A quick save keeps the scene's voice recording and where it was; a quick load plays it on from there with the scene's clock. Quick saves from before this find the recording from the script.
  - `Start` on the title asks `New Game` or `Continue` when there is a quick save; `Continue` loads it, a right click goes back to the title's buttons. With no quick save, `Start` begins a new game as in the original.
  - The message log draws every line at one size: a line that takes two rows on screen is no longer shrunk to the height of one.
