# Connecting the feed to the person's own Old Possum

Each person's Old Possum keeps its planner on their own device. There's no shared account and no server. "Connecting" means telling their copy of Old Possum where their feed file is. It then merges new tasks whenever it opens and every few minutes while open.

Pick the option that matches how they use Old Possum. If an option's button isn't in their Old Possum yet, fall back to option 4 and say that a newer Old Possum version will make it automatic.

## 1. Web version in Chrome or Edge on a computer (most people)

1. Save the feed to a folder that syncs to that computer:
   - Google Drive for desktop or OneDrive for desktop, or
   - a folder the Claude desktop app writes to
2. In Old Possum, open **Settings → Your records → Connect a task inbox folder** and pick that folder. The browser asks once for permission to read it. Choose "Allow on every visit" if offered.
3. From then on, Old Possum reads every `*_possum_inbox.json` in the folder when it opens.

## 2. Web version, any browser or phone, signed in with Google

Use this once Old Possum offers "Connect Google Drive".

1. Save the feed to Google Drive.
2. In Old Possum, open **Settings → Your records → Connect Google Drive**, sign in, and pick the feed file(s) in the Google file picker.
3. Old Possum can then read only the files they picked, nothing else in their Drive. It re-reads them on open.

This is why the skill always updates the same file rather than making a new one.

## 3. Mac app

In Old Possum, open **Settings → Your records → Watch a task inbox folder** and pick the synced or local folder. The app re-reads on launch, whenever the file changes, on waking from sleep, and every few minutes.

## 4. By hand (works everywhere)

Download or open the feed file. In Old Possum, open **Settings → Your records → Bring in tasks** and choose the file, or drag it onto Old Possum.

This merges the file, like the automatic options. It never replaces their planner.

## What they'll see

New tasks arrive as **letters in the planner's Post** (a new bookmark that appears once a feed is connected). Each waits there until they choose **Keep**, which files it under its project, or **Not for me**. Nothing reaches their planner without their say.
- Before they start the timer, one note says letters came ("Five letters came this morning"). It never interrupts a focus session or a break.
- Letters they turn away don't come back, and kept tasks are never overwritten by later feeds. Items in `done` tick off tasks they kept.
- If tidings are on, they take the Post's left page that day.
