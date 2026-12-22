# Settings file: possum_inbox_settings.md

One file per person, saved in their inbox folder (or pasted as a block into their scheduled task). Plain text. It's a living file: their Claude updates it every time they tell it about a change (see `projects.md`), and they can edit it by hand too. Always read it fresh at the start of a run. Most of it is their **projects**. Keep this shape:

```
# Old Possum inbox settings
Owner: <first name>
Time zone: <IANA zone, e.g. America/New_York or Europe/London>
Feed name: morning                      (file: morning_possum_inbox.json)
Default project: <name, e.g. Personal or Inbox>

## Projects

### <Project name> [<tag>]
- What it is: <one or two lines in their words>
- Sources: <accounts, channels, calendars that mostly belong here>
- People: <names or roles whose requests belong here>
- Words and topics: <words that signal this project>
- Not this: <things that look similar but belong elsewhere>
- Due-date habits: <optional>

### <Project name> [<tag>]
- ...

## Sorting rules
(Added while fine-tuning; newest last. These beat the project descriptions.)
- <YYYY-MM-DD>: <rule>, e.g. Emails from the printers → Book project

## Sources
- Email: <account and connector>
- Chat: <connector and scope, e.g. Slack workspace X: DMs, @-mentions, #channel-a>
- Calendar: <connector>, e.g. Google Calendar (primary); Apple Calendar via the Calendar app on my Mac
- Meetings: <e.g. Zoom for Claude: transcripts and recaps of my meetings>
- Scheduling: <e.g. Calendly: new, moved and cancelled bookings>
- Other: <connector and scope>

## What counts
- Default rules (requests to me, replies I owe, deadlines, follow-ups, my own promises, meeting prep)
- Add: <extra rules>
- Skip: <skip rules>

## Look back
- <since the last run | 30 days: anything still open>

## Tidings
- <off | on: happening only | on: happening and worth a look>
- Interests for worth a look: <only what they've named, e.g. book history, the local library>

## Destination
- Save to: <Google Drive / OneDrive / connected folder> "<folder name or path>"
- Old Possum connection: <folder connected in Chrome/Edge | Google Drive file picked in Old Possum | Mac app watches folder | Bring in tasks by hand>

## Schedule
- <e.g. Weekdays 7:40, with morning brief> / not scheduled
- Runs on: <cloud | my Mac (needed for Apple Calendar via the Calendar app)>

## Change log   (newest last; keep the latest 20)
- <YYYY-MM-DD>: <what changed, in a few words>
```

**There are no default settings.** The file is always created with the person during setup (`setup.md`). A scheduled run without it stops and asks them to set up.
