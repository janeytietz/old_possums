# The task inbox feed: what Old Possum reads

A task inbox, such as the old-possum-inbox skill, writes a file named
`<name>_possum_inbox.json`. Old Possum reads it either from a folder or as a
file you bring in by hand. It never writes the file back, and it ignores any
field it doesn't know, so you can add fields without breaking older copies of
the app. The reading code is `js/inbox-merge.js` (`readFeed`), and its tests
are in `tools/inbox-test.mjs`.

```json
{
  "version": 1,
  "generatedAt": "2026-12-18T07:41:00",
  "owner": "Robin",
  "project": "morning",
  "tasks": [
    { "sourceId": "gmail:abc123", "title": "Send Sam your notes on chapter two",
      "notes": "Email from Sam, 16 Dec.", "due": "2026-12-18", "remindAt": "",
      "tags": ["work"], "projectName": "Work", "parentSourceId": "", "status": "open" }
  ],
  "done": ["gmail:old456"],
  "tidings": [
    { "id": "slack:room-move", "kind": "happening",
      "text": "The reading group moves to the back room from January.",
      "from": "Slack, 17 Dec" },
    { "id": "news:binding", "kind": "worth",
      "text": "A short history of medieval bookbinding, six minutes.",
      "from": "A newsletter you get", "link": "https://example.com/binding",
      "why": "Because you said you like book history." }
  ]
}
```

## Tidings (optional)

Tidings are things to know, not to do. They take the left page of the Post on
the day they're written, and Old Possum forgets them the next day. Nothing is
waiting to be decided and there's nothing to clear. Leave `tidings` out, or
send an empty list, when there's no news.

| Field | What it is |
|---|---|
| `id` | Stays the same for the same piece of news. A later feed on the same day replaces the day's tidings, and the `id` is how Old Possum remembers which ones you've made into tasks. |
| `kind` | `"happening"` means something going on around you, from your own inbox. `"worth"` means reading you might like. Anything else counts as `"happening"`. |
| `text` | One plain sentence in the inbox's own words, up to 220 characters. |
| `from` | Where it came from, in a few words: "Slack, 17 Dec" or "Email from the office". |
| `link` | `"worth"` only, optional. An `https://` link that shows as "Read it". Any other kind of link is dropped. |
| `why` | `"worth"` only, optional. Why it was picked ("Because you said you like book history"), so the person can tell you when you've got their taste wrong. |
| `projectName` | Optional. The project a tiding goes under if the person makes it into a task. |

**How many:** Old Possum shows at most six `happening` and three `worth`, in
the order they come, so put the most useful first. Fewer is better. On a quiet
day, send one line or none.

**When:** Old Possum only shows tidings whose `generatedAt` is today, and never
on a break.

### Keeping it private

The feed is a file on the person's own computer or in their own Drive. Old
Possum keeps it there: tidings never go into buddy rooms or backup copies, and
nothing is sent to a server. The inbox has to keep its side of that promise:

- **Write a summary, never a quote.** Leave out message bodies and email
  addresses, and leave out other people's private details.
- **Leave out anything sensitive entirely**, whatever its source: health,
  pay, HR matters and family matters.
- **Only news the person would be glad to read at their desk.** Skip gossip,
  anything about a named colleague's performance, and anything said in
  confidence.
- **`worth` comes only from interests the person has written down** in their
  inbox settings, never from guesses about their private life.
