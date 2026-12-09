# Neon Genesis Evangelion: Girlfriend of Steel — Special Edition (Web Port)

A zero-dependency browser port of **Neon Genesis Evangelion: Girlfriend of Steel Special Edition (2006)** with live **English (2006 SE)**, **Russian (1997 patch bitmaps + English retained for new 2006 SE scenes)**, and **Japanese (original script text)** switching.

## Requirements

- **Node.js 20+** (zero npm packages required — uses Node built-ins only)
- A local copy of the **2006 Special Edition** game folder (containing `text.idx`/`text.lb5`, `eve1024.*`, `face1024.*`, `film1024.*`, `textbmp.*`, `bg02.*`, `music.*`, `se.*`, `voice.*`, etc.) placed in either:
  - `./game-data/` inside this repo,
  - `~/Downloads/Neon Genesis Evangelion Girlfriend of Steel Special Edition/`, or
  - any directory pointed to by `GOS_SE_DIR`.

## Quick Start

```bash
npm start
```

Or with a custom game directory / port:

```bash
GOS_SE_DIR="/path/to/Neon Genesis Evangelion Girlfriend of Steel Special Edition" PORT=5173 npm start
```

Then open **http://127.0.0.1:5173/** in your browser. It opens on the start page: `About` (what the port is, what it adds and how it is built), `Download` (empty for now) and `Play`, where you pick the language and press `Start`. `#about`, `#download` and `#play` at the end of the address open a tab directly.

## Verify All 62 Scripts & Decoders

```bash
npm run verify
```

## Controls
- **Click / `Space` / `Enter`**: Advance dialogue or skip wait
- **`Ctrl`** (held): Skip, for as long as it is held; the voice keeps in step, so the scene goes on from where it was let go
- **`Esc`** (or the `PAUSE` tab that comes down when the pointer is at the top edge of the picture): open the Pause Panel (pauses timer & voice playback). Right click or `Esc` goes back; `RETURN` resumes. The Pause Panel is there in the game only: on the title screen, its settings and album, and on the save panel, `Esc` goes back like a right click
- **`Alt`+`Enter`**: Toggle full screen
- **`L`**: Cycle subtitle & UI language live (`EN` → `RU` → `日本語`)

## Architecture & Features
- **Direct archive streaming & on-the-fly decoding** ([server/decoders.mjs](server/decoders.mjs), [server/server.mjs](server/server.mjs)):
  - `BP3` 24-bit (`0x88888888`) and 32-bit RGBA (`0x88888899`) images (`eve1024`, `eve2048`, `event`, `face1024`, `bg02`, `frame`, `stafroll`, `textbmp`)
  - `DFS1` / `DFS0` `.ZDF` multi-frame animations (`film1024`, `film2048`, `event`)
  - 1997 Russian patch `.BP2` subtitle bitmaps (`data/ru/TEXTBMP.DAT` + `data/ru/TEXTBMP.TXT`, 2,897 entries)
  - HTTP `206 Partial Content` WAV streaming directly from `music.bin`, `se.bin`, and `voice.bin`
  - H.264/AAC opening movie (`public/movie/opening.mp4`)
- **Language Support (`EN` / `RU` / `日本語`)**:
  - **EN**: Official 2006 Special Edition subtitle bitmaps (`textbmp.lb5`, 3,424 entries).
  - **RU**: Authentic 1997 Russian patch subtitle bitmaps for all 2,821 shared dialogue occurrences (`RU · 1997 Patch`), while all 520 new 2006 Special Edition scene lines (`ja001`, `ja002`, `ja003`, SE ending lines in `ava039b`) automatically stay in English (`2006 SE Scene · EN`).
  - **日本語**: Original decrypted 2006 SE script text directly from `text.lb5`.
- **Full 2006 SE Engine** ([server/script-parser.mjs](server/script-parser.mjs), [public/js/vm.js](public/js/vm.js), [public/js/stage.js](public/js/stage.js), [public/js/audio.js](public/js/audio.js)):
  - Executes all 62 decrypted scripts with variables/arrays, indented `if`/`loop` blocks, `call`/`return`, Adventure Exploration (`%cmnd`), Story Choices (`%select`), HD `face1024` portraits, `%sprite` layered cel animations & AND masks, `%film` ZDF playback, `%selSpeed` camera pan & shake, the original's own title, settings, album and save scripts (tilted `bg02`/`bg03` title scene, `select02` menus, the 99-slot Save Panel and the 37-page Album Panel), and on-screen subtitles. Port extras live in the Pause Panel, drawn on the game canvas from the save panel's own artwork: Skip, quick save/load and a hint on four lamp keys, the message log, Chapter/Ending Jump, a flowchart of the story's choices, language, pacing, volume, full screen, opening-movie replay, JSON save export/import, Return to Title and Exit Game. The page has no menu bar.
  - Start page ([public/js/front.js](public/js/front.js)): a browser lets a page make sound only after a click, so instead of starting by itself as the original does, the page opens on three tabs, About, Download and Play, and `Start` on Play is that click. It is dressed as the title screen (its own ground, lettering and copyright line, read from the game's files; the tabs and `Start` are the title menu's boxes with the port's orange light, and `Start` flashes as the title's buttons do) over the Pause Panel's screen (honeycomb, warning-stripe head, serif capitals, orange line work). About shows the Flowchart, the Hint page and the wide layout with a picture each, taken from the port in Chapters 1 and 2 ([public/img](public/img)). Its text is page text, in English, Russian and Japanese: it wraps, scrolls, the GitHub link works and the tabs, language choice and `Start` work from the keyboard. The language picked there is the game's, and once the game has been started from Play, the page opens on Play next time.
  - Chapter/Ending Jump lists only what has been played: a chapter shows once the story has been at or past it, an ending once it has been played, and the rest read "Not yet read". Saves made before this count too, and the record travels with exported saves. The "(EN)" mark on the 2006 bonus chapters (no Russian lines) shows only in Russian.
  - Flowchart (Pause Panel → `FLOWCHART`, over the whole window; right click or `Esc` goes back): the chapters from the prologue to the climax with the five choice windows between them: Asuka's quiz, the Hakone date plan (its three stops as a grid of the places, the plan picked joined up; the plan and the choice after it change the date's scenes and one before the climax), the choice about the date with Mana, the corridor's (what Shinji thinks of doing, opened from the exploration's think menu), and the climax's four answers down to the endings. The answer the game being played picked is lit as the choice window's bar is, answers picked in some other game (or whose ending has been played) are outlined, and a blinking mark shows where the game is (beside a choice whose window is open, on the line after one it has gone past). A click on a choice goes back to it with its window open; a click on a chapter or an ending played jumps there. Picks are kept in saves and in the browser and travel with exported saves; for a game played before the flowchart was there, the date plan and the choice after it are read back from the game's own variables, while the quiz and the corridor leave nothing behind and show as passed with no answer lit. The rest of the exploration parts' look/move/think menus are not on it: what is picked there is only kept for that exploration, and every way through it leads on to the same scene.
  - Hint (Pause Panel → the `HINT` lamp key; the key again, right click or `Esc` goes back): the way on from where the game is. In an exploration it lists the fewest picks that take the story on, each as the menu's button (look, talk, think, move), the item of the list it opens (East, Unit-00 Cage…) and the place it leads to, from the place the game is at; with a menu or one of its lists open it starts from there. The exploration's script is run ahead on a copy of the game's variables (lines, sounds and films passed over, nothing shown), every pick tried, so what has already been looked at or talked about counts. In a story scene it says there is nothing to pick, and at a story's choice window that any answer goes on and the flowchart shows what each changes ([public/js/hint.js](public/js/hint.js)).
  - Wide layout (on by default; `Layout` in the Pause Panel's Settings switches back to the original's): in story scenes the picture is enlarged to the browser window, and the line, the faces and the menus stand on its bottom rows instead of in a black band under it. Title, settings, album and staff roll are drawn as in the original.
  - Font (Pause Panel → Settings → `Font`: `Original`, `Sans-serif`, `Serif`, `Rounded`; [public/js/fonts.js](public/js/fonts.js)): `Original` keeps the game's lettering, its line pictures and its gothic face. The others letter the story's text in a face the computer already has (nothing is downloaded): the line, the Japanese line under it, the choice windows and the log. A line is set where its picture would be, at the size the pictures' letters are, broken into one or two rows between words as the pictures are, so the faces above it stay where they were; a choice too long for its window at that size is set smaller so the window stays inside the game window. Rounded is Arial Rounded, which comes in bold only and has no Cyrillic, so its English and Russian are set bold throughout (the Cyrillic from a plain sans face). English and Russian lines are pictures in the game, so their text comes from [data/lines.json](data/lines.json) (served at `/api/lines`): 3,327 English and 2,807 Russian lines read from those pictures by OCR, so a few small slips may remain, mostly in Russian. A line it does not have is shown as its picture. The panels, the title and the settings menus keep the game's look.
  - Sound goes through the Web Audio API so it stays clean in a browser: a sound that is stopped or replaced fades out over a few milliseconds instead of being cut mid-wave (which pops), volume changes and fades glide instead of stepping, and looping ambience plays from memory without the gap an `<audio>` element leaves at each repeat. Levels, fade lengths and channel behaviour are the original's.
  - In English and Russian, the game's own lettering that is part of its pictures is redrawn in the reader's language in the same colours: the lines under the title and settings menus, the album's two hints, the save slots' place names and date, and BACK on the RETURN button; the settings lists' fixed items (戻る, 大/中/小/極小) are translated too. In Russian the English of the menus and panels is translated as well: the title and settings menu buttons, the Save and Album panels' plates, the SAVE/LOAD/VOID lever caps on every frame of their animation, RETURN and DATE OF THE REAL WORLD, the album's "Animation" captions, and the Pause Panel's plate, tab, lamp keys and chapter tags ([public/js/ui-words.js](public/js/ui-words.js), [public/js/lettering.js](public/js/lettering.js)). Everything is drawn over the original pictures at run time; Japanese keeps the original's pictures untouched. In full screen the original's strip at the top of the picture (quit, back to a window) is left out: both are in the Pause Panel.
  - Two empty waits are cut: at start-up the opening movie begins once the maker logos have faded to black (the original holds about 4 s more on black), and leaving the album brings the title back as soon as the album has slid away (the original holds 1.5 s on black).
  - Two album slips of the original are mended: the mouse wheel zooms a picture about the pointer (the original's zoom slides towards the bottom left after the first step), and clicking a locked thumbnail leaves the other thumbnails working (in the original they stop answering until the album is reopened).
  - Pacing: `Voice Sync` is the original's. A story scene's voice is one recording its lines are timed against, so with `Click` each line still plays to its end and the scene goes on by itself, without waiting for a click (the recording also carries the scene's footsteps, traffic and other ambience, which would fall silent in a wait); a click before the line has ended skips the rest of its voice, and the text and voice stay in step. After a click, a silent gap before the next line in which only faces open and close is skipped with it; a gap that changes the picture or runs an animation keeps its time.
  - A quick save keeps the scene's voice recording and where it was; a quick load plays it on from there with the scene's clock. Quick saves from before this find the recording from the script.
  - `Start` on the title asks `New Game` or `Continue` when there is a quick save; `Continue` loads it, a right click goes back to the title's buttons. With no quick save, `Start` begins a new game as in the original.
  - The message log draws every line at one size: a line that takes two rows on screen is no longer shrunk to the height of one.
