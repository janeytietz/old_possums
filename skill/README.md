# The Old Possum inbox skill

A skill for [Claude](https://claude.ai) that finds what you need to act on in your own email, chat and calendars, and writes it to a file Old Possum can read. The tasks arrive as letters in the planner's Post, and wait until you keep them or turn them away.

Your own Claude runs it, with your own accounts connected. It only reads them, and the file it writes stays in your own storage. Nothing goes to Old Possum's makers, and no API key is needed.

## Set it up

1. **Get the skill.** Download this repo (Code, then Download ZIP), and zip the `skill/old-possum-inbox` folder by itself.
2. **Upload it to Claude,** in Settings, under Skills. Code execution needs to be on.
3. **Connect** the email, chat, calendar and storage you want it to use, in Settings, under Connectors.
4. **Start a chat** and say "Set up my Old Possum inbox". It asks a few questions, writes your settings file, and does a first run with you.
5. **Connect the file** in Old Possum: Settings, Your records.

By default each run looks at what's new since the last one. To catch older loose ends, ask it to gather anything still open from the last 30 days.

The file format is described in [reference/feed-format.md](old-possum-inbox/reference/feed-format.md), and what the app does with it in [tools/inbox-feed.md](../tools/inbox-feed.md).
