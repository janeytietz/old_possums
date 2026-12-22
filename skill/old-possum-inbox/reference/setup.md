# Setting up someone's Old Possum inbox

This is always the first thing someone does with the skill. It ends with their own settings file, `possum_inbox_settings.md`. A short guided setup with the person. Ask in small groups (two or three questions at a time, as choices where possible). **Save as you go:** create the settings file as soon as the projects are agreed (step 3), and update it after each later step. If setup stops halfway, nothing is lost, and next time it carries on from the file. Use what their connectors and message already show rather than asking. Skip anything they've already answered. Aim for about five minutes.

## 1. What they use

**Find out first:** list this session's connectors and what each can read. Then ask only what's left:

- **Email:** which accounts? (e.g. work Outlook, personal Gmail)
- **Chat:** Slack or Teams? Which workspaces, and which channels or DMs matter? Default: their DMs and any channel where they're @-mentioned.
- **Calendars:** Google, Outlook, Apple or iCloud? See the Apple module in `sources.md`.
- **Meetings and scheduling:** Zoom (transcripts and recaps of their meetings) or Calendly (bookings through their link)? Both have connectors.
- **Anything else** with a connector they want included, e.g. Asana, Linear, Notion or Todoist tasks assigned to them.

**If a source they want isn't connected:**
- Search the connector registry. If a connector exists, suggest it.
- Apple Calendar has no connector; offer the options in `sources.md`.

## 2. What counts as a task for them

Offer the default (requests to them, replies they owe, deadlines, follow-ups, promises in their own sent mail, prep for meetings) and ask what to add or skip. For example:
- skip newsletters
- skip automatic alerts from named tools
- skip meeting invites they've accepted
- add anything mentioning "invoice"

Write their answers down as plain rules.

**How far back.** Ask whether each run should look only at what's new since the last run (the default), or gather **anything still open over a longer window, such as the last 30 days**. The longer window catches older loose ends, but runs take longer and the first post is bigger. If they name a window, write it in `Look back`.

**Tidings (optional).** Ask whether they'd like a few lines of news with the morning post: things to know, not to do, such as a room change, an office closure or a reply that settles something. Off unless they want it. If they do, ask whether to add "Worth a look" (reading they might like), and if so which interests to use. Never guess interests.

## 3. Projects (the most important part)

The settings are mostly the person's project definitions, so spend most of the setup here. Follow `projects.md` for what a definition holds.

1. **Ask what projects they keep in Old Possum,** or want to. If they already use Old Possum, use their existing project names, so tasks land in projects they already have.
2. **Draft a definition for each project from what you saw in step 1.** For each, propose:
   - which sources mostly belong to it
   - the people who come up
   - a few telling words
   - anything that looks similar but isn't it ("Not this")

   Show the drafts in a few lines each and let them correct them. Don't make them write from scratch.
3. **Ask for a short tag per project** if they'd like one, and which project catches everything else.
4. **Sort test:** take five to ten real items from their sources, show which project each would go to, and fix the definitions until they agree.
5. **Tell them sorting will keep improving:** they can say "that should be <project>" or "review my sorting" any time, and their Claude adds a rule.

## 4. Where Old Possum is, and where the file goes

Ask how they use Old Possum. Then follow `connect-old-possum.md` to pick the destination and connection.

**GitHub web version (most people):**
- **Chrome or Edge on a computer:** save to a folder that syncs to that computer (Google Drive or OneDrive for desktop, or a local folder via the desktop app), then connect that folder once in Old Possum.
- **Signs in with Google** (once Old Possum's Google Drive connection is available): save to Google Drive, then pick the feed file once in Old Possum.
- **Safari, Firefox or phone:** any destination; they bring the file in with "Bring in tasks".

**Mac app:** a synced or local folder that the app watches. If the Mac doesn't sync the cloud this session can write to, suggest a cloud it already syncs (Dropbox, OneDrive or Google Drive for desktop), or installing Google Drive for desktop.

The default is a Google Drive folder named "Old Possum inbox".

## 5. When it runs

Ask whether they want it automatic.

- **Default:** weekdays, before their workday. Pick a time like 7:40 in their time zone, not on the hour.
- **Also offer:** running it together with a morning brief ("Give me my morning brief, then run old-possum-inbox").
- **Mac-only sources** (Apple Calendar via the Calendar app, or a local folder): the scheduled task must run on their Mac, with the Claude desktop app open at that time.

## 6. Save, test, schedule

1. **Finish their settings file.** It already exists from step 3. Fill in the rest in the format of `settings-template.md` and show them the whole file in a few lines.
   - Save it in their inbox folder: Google Drive, OneDrive, or a connected folder on their computer.
   - If none of these is available, give them the file to download and keep, and paste its contents into their scheduled task.
   - Say where it is, and that they can open and edit it themselves.
2. **Do one real run now,** so they see the first feed and the summary. Ask them to bring it into Old Possum, or connect it, following `connect-old-possum.md`, and to check that a task or two look right.
3. **If they want it automatic,** create the scheduled task with their yes. The prompt is:
   ```
   Run the old-possum-inbox skill. Settings: <where the settings file is>.
   ```
   Tell them what time it runs and whether it needs their Mac.
4. **Tell them they can change any of this later** by asking their Claude to "change my Old Possum inbox settings", "that should be <project>" or "review my sorting".
