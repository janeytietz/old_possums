# Projects: sorting tasks and fine-tuning

A person's settings are mostly their **project definitions**: what each Old Possum project is, and how to recognise its tasks. Sorting well is what makes the feed useful, and it gets better as the person tunes it.

## What a project definition holds

Each project in the settings (see `settings-template.md`) can have any of these. Only the name is required.

| Part | Example |
|---|---|
| Name and tag | Book project [BOOK] |
| What it is | The novel I'm finishing with my publisher |
| Sources | Book Gmail label; Slack #book |
| People | Sam (editor); the printers; my agent |
| Words and topics | proofs, cover, chapter, contract, launch |
| Not this | the reading group |
| Due-date habits | proofs back within a week |

## Sorting a task

Use the first step that decides it:

1. **Sorting rules** (the dated rules the person added while tuning) always win.
2. **"Not this"** lines rule a project out.
3. **Source plus topic:** the task's source is listed for a project and its subject fits "What it is" or "Words and topics".
4. **People:** the sender or the people involved are listed for one project only.
5. **Topic alone:** the subject clearly matches one project's description.
6. **Otherwise:** the default project.

**If two projects fit equally:**
- File the task under the best guess.
- Add the tag `check` and start `notes` with "Filed under <project> because <reason>; could be <other>."
- Mention these in the summary.

Never invent a new project. If many tasks don't fit any project, say so in the summary and suggest a new project for the person to approve.

## Updating the settings (fine-tuning)

The settings file follows the person's own words. **When they tell their Claude a change, that is their yes:** update `possum_inbox_settings.md` straight away, in the same turn. Show the changed lines, add a dated line to its change log, and offer to undo. Don't ask "shall I save that?" first.

- **"That should be Work"** (about a task):
  - Add the smallest rule that fixes it to the sorting rules, dated, e.g. "Emails from the printers → Book project".
  - If it's really about what a project is, edit that project's definition instead.
- **Add, rename, merge or retire a project, or change its description, people or words:** edit it. Tasks already imported stay in their old project in Old Possum; new ones follow.
- **"Skip X", "add Y", "stop reading #channel", "change the time":** edit what counts, sources or schedule. Update the scheduled task too if this session can.
- **"Review my sorting":** go through the latest feed's tasks by project, and apply each correction they give as above.

**Corrections made in Old Possum itself (optional):**
- Some versions of Old Possum write `possum_feedback.json` in the inbox folder, listing feed tasks the person moved to another project (`sourceId`, `from`, `to`). Those moves are the person's own edits.
- At the start of each run, add each new move to the change log ("moved 'Reply to Sam' from Personal to Book project").
- When the same pattern shows up twice (same sender, channel or source moved to the same project), add the rule automatically, dated and marked "(from Old Possum moves)". Mention it in the summary with how to undo it.
- A one-off move is logged but doesn't become a rule.

**What only gets suggested:** changes that are Claude's own idea (a rule you spotted that the person never acted on, a tidy-up) are proposed as one line and saved only once they agree.

**Tidy up:** if the sorting rules pass about 15, or two contradict, offer to fold them into the project definitions.

**If the file can't be saved:** if you can't write to where it lives (e.g. the settings are pasted into a scheduled task), give them the updated file or block to replace the old one, and say exactly where it goes.
