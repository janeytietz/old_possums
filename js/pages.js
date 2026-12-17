// Which planner pages (ribbon bookmarks) show. You keep the ones you use in
// Settings, Your planner, and tuck the rest away; a tucked-away page keeps
// everything on it. Today and Notes always stay (Notes is where the pig leaves
// your stray thoughts). Hours and the Post come and go with what they're for.

import { state, update, CHOOSABLE_PAGES } from './store.js';
import { inboxConnected } from './inbox.js';

/** Pages that can't be tucked away, and why (shown under their ribbon). */
export const ALWAYS = { today: 'always here', notes: 'always here' };
export { CHOOSABLE_PAGES };

export function pageShown(id) {
  if (id === 'hours') return !!state.timesheet.on;
  if (id === 'post') return inboxConnected();
  if (ALWAYS[id]) return true;
  return CHOOSABLE_PAGES.includes(id) && state.planner.pages.includes(id);
}

export function togglePage(id) {
  if (ALWAYS[id] || !CHOOSABLE_PAGES.includes(id)) return;
  update('planner', (s) => {
    const on = s.planner.pages.includes(id);
    s.planner.pages = on ? s.planner.pages.filter((p) => p !== id) : CHOOSABLE_PAGES.filter((p) => p === id || s.planner.pages.includes(p));
  });
}
