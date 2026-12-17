# Working notes

How the pieces fit, for anyone changing the app. The project README is the outward-facing introduction.

## Building the Mac app

`./mac/build.sh --open` makes `mac/build/Old Possum.app` (Swift, AppKit and WebKit; signed for this Mac only). The web files are copied into the app, so rebuild after changing them. The Mac app keeps its own data, separate from the browser's: use Settings, "Make a copy" in the browser and "Bring in a copy" in the app to move your tasks across. `OldPossum --selftest` (run the binary inside the app) checks a build: it reports whether Apple Intelligence is available and sorts two made-up notes on the Mac, starts and pauses the timer from the Mac side, opens the scene window, prints what it sees and quits. The icon is made by `mac/scripts/make_icon.py`. The menu bar possum is made by `tools/art-src/menubar/make_menubar.py` from the woodcut drawing's own ink lines.

## How buddy rooms work

Rooms are peer-to-peer, so there's no server to run or pay for. Browsers find each other through public [Nostr](https://nostr.com) relays using [Trystero](https://github.com/dmotz/trystero), then talk directly over WebRTC, end-to-end encrypted. The room code is also the password for the matchmaking messages.

Good to know:

- Anyone with the link can join, so share it like you'd share a video-call link.
- While someone is focusing, anything you send them (a paw, a message, news that you finished a task) waits until their break.
- People in the room see your name, cat, timer, and (if you allow it) your category and current task. As on any video call, peers can see each other's IP address.
- Some strict networks (certain offices and universities) block direct peer-to-peer connections. If two people can't see each other, try a different network or a phone hotspot. For a sturdier setup you can add a TURN server, or swap Trystero's Nostr strategy for its Supabase or Firebase one (same API, free tiers). Both are a few lines in `js/room.js`.

## The art

Your buddy is a medieval, woodcut-style drawing: the possum in `assets/art/possum-writing.svg`, the cat in `assets/art/cat-writing.svg`. It started as a draft from an image tool and was traced into vector in Adobe Illustrator, then loosened so it looks hand-drawn: fewer strokes, a few flat hand-coloured washes, slightly crooked lines. Nothing in it is a live filter.

- `js/scene/art.js` loads the drawing for your beast, repaints a cat's fur for each coat (the `COATS` table) and makes the small faces for friend lists and the buddy picker. Beasts and backdrops are listed in `js/coats.js`; which ones you've unlocked is in `state.unlocks`.
- `css/scene.css` holds the poses: writing while you focus, looking up on breaks, eyes shut when you're away (the possum will play dead once that drawing exists). The head, arms, tail and eyelids are separate layers, so motion is small and held, like a paper cut-out.
- `tools/art-src/` rebuilds the drawing from the draft: `layers.py calm` splits it into colour and ink layers for each moving part, `trace-layers.jsx` traces them in Illustrator, and `assemble-layers.py calm` writes the SVG. `tools/trace-compare.html` compares the versions we tried.
- The possum (the default buddy) goes the same way: `possum-calm.py`, then `trace-layers.jsx` (put `layers-possum-calm` in `trace-dirs.txt`), then `assemble-layers.py possum-calm` writes `assets/art/possum-writing.svg`. `make_paw.py possum` cuts its hand for peering over the planner (`assets/art/possum-paw.svg`).
- `tools/art-src/margins/cut_corners.py` cuts the vine-and-figure corners out of the cream scene into `assets/art/margins/`.

To add a coat: add an entry to `COATS` in `js/scene/art.js` and to `COAT_LIST` in `js/coats.js`.

## Project layout

```
index.html               page structure (scene, timer card, panels, planner, dialogs)
css/app.css              calm UI styles, light and dark
css/scene.css            where the cat sits, its poses, evening dimming
js/main.js               wires everything together; the three screens; holding things until your break
js/timer.js              pomodoro engine (timestamp-based)
js/store.js              saved state, stats and XP, import/export, upgrades from older versions
js/planner.js            projects, tasks, links, reminders, repeats, follow-ups, archive, automations
js/ui/planner-view.js    planner views and the task editor
js/ui/session.js         "this session" checklist and quick-add
js/room.js               buddy rooms (peer-to-peer)
js/scene/scene.js        your cat on screen, speech bubble, hearts
js/scene/art.js          loads the cat drawing, coats, faces
js/ui/*.js               settings, stats, toasts
js/sound.js              synthesized chimes (Web Audio)
js/pip.js                pop-out mini timer
sw.js, manifest.webmanifest   offline and install
assets/art/cat-writing.svg   the cat drawing (layers: tail, static, head, arm, lids)
tools/art-src/           draft images and the trace pipeline
tools/serve.py           local server with caching off
```

Your data stays in your browser (localStorage). Use **Settings → Your data** to export a backup or move it to another browser.
