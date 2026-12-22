# Old Possum’s Book of Productivity

A calm focus timer that looks like a page from a medieval bestiary. A woodcut possum writes at its desk while you work, puts its quill down on your breaks, and dozes when you pause.

**Try it:** [janeytietz.github.io/old_possums](https://janeytietz.github.io/old_possums/). It runs in your browser, with nothing to sign up for.

## What it does

- **Focus sessions and breaks**, with the lengths you choose. Reminders and messages wait quietly until your break instead of interrupting you.
- **This session:** pick a few tasks, drag them into order, and tick them off as you go.
- **A planner** with projects, tasks with steps, reminders and repeating tasks, in today, week, column, board and calendar views. Each task can have a planned day as well as a due date, and tasks you're waiting on someone for come back on a day you pick. Pages you don't use can be hidden.
- **The post:** tasks from a task inbox (the [Old Possum inbox skill](skill/README.md), run with your own Claude) arrive as letters, and wait until you keep them or turn them away. Bring a feed file in by hand, or let Old Possum read a folder (Chrome, Edge and the Mac app). On days the inbox sends tidings (a few lines of news, not tasks), they take the left page of the post and are gone the next day. The feed is described in [tools/inbox-feed.md](tools/inbox-feed.md).
- **Notes:** write anything, and it's sorted into tasks, with dates and projects picked up from your words.
- **The hungry pig** catches stray thoughts while you focus and puts them on your Notes page when the session's over, to sort with the rest.
- **Bestiary cards:** every four focus sessions earns a card. Cards unlock new beasts (the cat comes first), coats and backdrops.
- **Study with friends:** share a link to work side by side, share one timer, and send each other messages that wait for your break.
- **Install it** as a desktop app from Chrome, Edge or Safari. It works offline.

## The Mac app

There's also a native Mac app, in `mac/`, that adds:

- **A tiny possum in the menu bar** with the countdown. Click it to add a task, tick tasks off, or change focus and break lengths.
- **A floating scene window** that stays above your other windows. Drag it from anywhere, and tick off the task you're on.
- **Mac notifications** when a session or break ends.
- **A task inbox folder it watches**, so new tasks arrive in the post as soon as the feed changes.
- **Note sorting with Apple Intelligence**, on your Mac (macOS 26 with Apple Intelligence on).

To build it, you need the Xcode Command Line Tools:

```bash
./mac/build.sh --open
```

## Your data

Everything stays on your device: in your browser, or in the Mac app. Settings lets you back it up and move it between browsers or to the Mac app.

- **Buddy rooms** connect people directly to each other (peer to peer, encrypted), with no server in between. Anyone with a room's link can join.
- **Sorting notes with Claude** is optional. It uses your own Anthropic API key, and sends only your notes, today's date and your project names.
- **A task inbox** is a file on your own computer. Old Possum only reads it; it never reads your email, chat or calendar itself.

## Run it yourself

It's plain HTML, CSS and JavaScript, with no build step. Start a local server, then open http://localhost:8000:

```bash
python3 tools/serve.py
```

The task inbox merge has tests (Node 20 or newer):

```bash
node --test tools/inbox-test.mjs
```
