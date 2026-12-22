# Feed format (version 1)

Old Possum reads this exact shape. Don't add fields it doesn't list; it ignores unknown fields. `tidings` is optional: add it only when the settings turn tidings on.

```json
{
  "version": 1,
  "generatedAt": "2026-12-18T07:40:00-05:00",
  "owner": "Robin",
  "project": "Inbox",
  "tasks": [
    {
      "sourceId": "outlook:AAQkAGI2...",
      "title": "Send Sam chapter notes",
      "notes": "Sam asked by email, 16 Dec.\nWants your comments on chapter two before Thursday's meeting. The opening scene matters most.",
      "due": "2026-12-18",
      "remindAt": "",
      "tags": ["morning", "BOOK"],
      "projectName": "Book project",
      "parentSourceId": "",
      "status": "todo"
    }
  ],
  "done": ["slack:C0123ABCDEF:1700000000.000100"],
  "tidings": [
    { "id": "slack:C0123ABCDEF:1700000000.000200", "kind": "happening",
      "text": "The reading group moves to the back room from January.", "from": "Slack, 17 Dec" }
  ]
}
```

## Fields

| Field | Rules |
|---|---|
| `generatedAt` | Now, ISO 8601 with the person's UTC offset. |
| `owner` | The person's first name from settings. Old Possum shows it when connecting, so nobody connects someone else's feed by mistake. |
| `project` | The settings' default project. |
| `sourceId` | Stable: the same thing gives the same id every run (see `sources.md`). This is how Old Possum avoids duplicates and remembers deletions. |
| `title` | **Two to five words, 40 characters at most,** starting with a verb. See "Short titles" below. |
| `notes` | Everything the title leaves out. First line: who asked, where and when. Then up to four short lines: what exactly is wanted, by when, and anything needed to do it. Separate lines with `\n`. A summary, never the full message text. |
| `due` | YYYY-MM-DD only if a date was stated or clearly implied; otherwise `""`. |
| `remindAt` | YYYY-MM-DDTHH:MM, only if the person's rules ask for reminders; otherwise `""`. |
| `tags` | Always the feed name, plus the project's tag if it has one. Add `check` when the project was a close call (see `projects.md`). |
| `projectName` | From the person's projects and sorting rules (`projects.md`); `""` means the feed's `project`. Old Possum creates the project if needed. |
| `parentSourceId` | For steps of a bigger item: the parent task's `sourceId`. Put parents before children. |
| `status` | Always `"todo"` for new tasks. |
| `done` | `sourceId`s from earlier feeds that are now clearly finished. Old Possum only ticks these; it never deletes. |

## Short titles, detail underneath

A long list of long titles is hard to read, so the title only has to remind the person which thing this is. Old Possum shows the title on its own and keeps the notes one click away.

| Instead of | `title` | Goes in `notes` |
|---|---|---|
| Reply to Sam about whether the chapter two notes can be ready before the meeting | Send Sam chapter notes | Who asked and when, which chapter, the meeting |
| Review and approve the final cover proof and send it back to the printers | Approve cover proof | The printers' email, what to check, where to send it |
| Reply to invite: Winter planning session with the reading group | Answer planning invite | The full event name, day and time |

- **Leave out of the title:** dates (that's `due`), the project (that's `projectName`), the app it came from, and reasons.
- **Keep in the title:** a name, when two tasks would otherwise look the same.
- **One message asking for several things** is one task with steps (`parentSourceId`), not several tasks. Steps have short titles too.
- **Read the titles back as a list** before saving. If one runs past 40 characters, move words into `notes`.

**Replace the whole file each run** (same file, same name). Old Possum merges it into the planner, so the person's own edits, deletions and ticks always win.

**When nothing new turns up:** still write the file, with `"tasks": []`, so `generatedAt` moves forward.

## Tidings (only if the settings turn them on)

Things to know, not to do. Old Possum shows them on the left page of its Post on the day they're written, and forgets them the next day.

| Field | Rules |
|---|---|
| `id` | Stable for the same piece of news, e.g. the message's `sourceId`. |
| `kind` | `"happening"`: something going on around them, from their own sources. `"worth"`: reading they might like, only from interests named in their settings. |
| `text` | One plain sentence in your own words, under 220 characters. |
| `from` | Where it came from, in a few words: "Slack, 17 Dec", "Email from the office". |
| `link` | `"worth"` only, optional: an `https://` link. |
| `why` | `"worth"` only, optional: why you picked it ("Because you said you like book history"). |
| `projectName` | Optional: where it goes if they make it a task. |

- **At most six `happening` and three `worth`,** the most useful first. Fewer is better. On a quiet day, send one or none.
- **Never something to do.** That's a task.
- **Summaries only:** no quotes, message bodies or email addresses.
- **Leave out anything sensitive** (health, pay, HR, family), gossip, and anything said in confidence.
