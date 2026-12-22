# Saving the feed

The file name is always `<feed name>_possum_inbox.json`, saved in the person's inbox folder, next to `possum_inbox_settings.md`.

**Update the existing file in place,** so its file ID and sharing never change. Their Old Possum may be connected to that exact file (Google Drive picker) or folder. Creating a new copy each day would break the connection.

## Google Drive (Drive connector)

1. **Find the folder** named in the settings (default "Old Possum inbox"). Create it if it isn't there.
2. **Find the feed file in it:**
   - If it exists and this connector can edit it, update its content.
   - If it can't be edited (made elsewhere), create a new file once. Tell the person, so they can remove the old one and reconnect Old Possum to the new one.
3. **Never** change the file's or folder's sharing.

## OneDrive or SharePoint (Microsoft 365 connector)

Same steps, if the connector can write files. If it can only read, fall back to the next option that works.

## Dropbox, Box or other cloud storage with a connector

Same steps, if the connector can write files and the person's computer syncs that storage.

## A folder on their computer (Claude desktop app)

Write to `<connected folder>/Old Possum inbox/<feed name>_possum_inbox.json`. This suits:
- the Mac app watching that folder
- Old Possum in Chrome or Edge connected to that folder
- a folder that Google Drive or OneDrive for desktop syncs

## None of the above

Give the person the file to download, and tell them how to bring it in (`connect-old-possum.md`, option 4).
