// Settings dialog. Every field saves as you change it — no Save button.

import { state, update, on, exportData, importData, resetAll, DEFAULT_MESSAGES, PROJECT_COLORS } from '../store.js';
import { COAT_LIST, BEAST_LIST, BACKDROP_LIST } from '../coats.js';
import { $, el, clamp, cleanText, uid, dayKey, icon } from '../util.js';
import { play } from '../sound.js';
import { getKey, setKey } from '../claude-sort.js';
import { isMac, send as sendMac, listShortcuts } from '../native.js';
import { toast } from './toast.js';
import { CHOOSABLE_PAGES, ALWAYS, pageShown, togglePage } from '../pages.js';
import { inboxConnected, feedLabel, bringIn, forgetFeed, connectFolder, stopFolder, canReadFolder } from '../inbox.js';
import { when, folderLine, reportBrought } from './post-view.js';

export function initSettings({ timer, buddyPreview, openPost }) {
  const dlg = $('#settingsDialog');

  $('#settingsBtn').addEventListener('click', () => {
    fill();
    dlg.showModal();
  });

  function fill() {
    $('#setName').value = state.profile.name;
    renderBeasts();
    renderCoats();
    renderBackdrops();
    renderClaudeKey();
    $('#setFocus').value = state.timer.focus;
    $('#setShort').value = state.timer.short;
    $('#setLong').value = state.timer.long;
    $('#setEvery').value = state.timer.longEvery;
    $('#setAutoBreak').checked = state.timer.autoBreak;
    $('#setAutoFocus').checked = state.timer.autoFocus;
    $('#followNote').hidden = !timer.override;
    renderCategories();
    $('#setArchive').value = state.planner.archiveAfter || 7;
    $('#setCountOn').checked = state.countdown.on;
    $('#setCountLabel').value = state.countdown.label;
    $('#setCountDate').value = state.countdown.date;
    $('#setTalks').checked = state.catTalks;
    $('#setMessages').value = state.messages.join('\n');
    $('#setSound').checked = state.sound.on;
    $('#setVolume').value = state.sound.volume;
    $('#setNotify').checked = isMac ? state.notify : state.notify && 'Notification' in window && Notification.permission === 'granted';
    $('#setTheme').value = state.theme;
    $('#setTime').value = state.scene.time;
    $('#setBell').value = state.deep.bell;
    $('#setLimit').value = state.deep.limit;
    $('#setMeetBreak').checked = state.meeting.offerBreak;
    $('#setMeetLong').value = state.meeting.longAfter;
    $('#setMeetRest').value = state.meeting.breakMin;
    $('#quietBox').hidden = !isMac;
    $('#quietWeb').hidden = isMac;
    $('#setQuiet').checked = state.quiet.on;
    $('#setQuietWhen').value = state.quiet.meetingsOnly ? 'meetings' : 'all';
    $('#setQuietOn').value = state.quiet.onName;
    $('#setQuietOff').value = state.quiet.offName;
    $('#quietNote').textContent = '';
    $('#setTimesheet').checked = state.timesheet.on;
    renderPages();
    renderInbox();
  }

  // ── Your planner: which pages (ribbons) it keeps ──
  // Each page's own ribbon, full length when kept, rolled up when tucked away.
  function renderPages() {
    $('#pagePicker').replaceChildren(...CHOOSABLE_PAGES.map((id) => {
      const src = document.querySelector(`[data-ptab="${id}"]`);
      const name = src?.querySelector('span')?.textContent || id;
      const look = src?.getAttribute('style') || '';
      const fixed = ALWAYS[id];
      const kept = pageShown(id);
      return el('div', { class: `pick${fixed ? ' fixed' : ''}`, style: look },
        el('button', {
          type: 'button', class: 'ribbon', style: look, 'aria-pressed': String(kept), 'aria-disabled': fixed ? 'true' : null,
          'aria-label': `${name}: ${fixed ? 'always kept' : kept ? 'kept. Click to tuck it away' : 'tucked away. Click to bring it back'}`,
          onclick: () => { if (!fixed) { togglePage(id); renderPages(); } },
        }, el('span', {}, name)),
        el('span', { class: 'roll', 'aria-hidden': 'true' }),
        el('span', { class: 'note', 'aria-hidden': 'true' }, fixed || (kept ? '' : 'tucked away')));
    }));
    $('#postIs').textContent = inboxConnected() ? 'Yours is.' : 'None connected yet.';
    $('#hoursIs').textContent = state.timesheet.on ? 'You do.' : 'You don’t, for now.';
  }

  // ── A task inbox (Your records) ──
  function renderInbox() {
    const feeds = Object.values(state.inbox.feeds).sort((a, b) => b.readAt - a.readAt);
    $('#inboxFeeds').replaceChildren(...feeds.map((f) => el('li', {},
      `${feedLabel(f)}, written ${when(f.generatedAt)}. `,
      el('button', {
        class: 'link-btn', type: 'button',
        onclick: () => { forgetFeed(f.key); toast(`Forgot ${feedLabel(f)}. Its waiting letters have gone; bring it in again any time.`, { timeout: 6000 }); },
      }, 'Forget it'))));
    const folder = state.inbox.folder;
    const box = $('#inboxFolder');
    box.hidden = !folder;
    box.replaceChildren(...(folder ? [
      isMac ? `The Mac app watches the folder “${folder}” and reads it when anything in it changes. ` : `Old Possum reads the folder “${folder}” when it opens, and every few minutes. `,
      el('button', { class: 'link-btn', type: 'button', onclick: () => stopFolder() }, isMac ? 'Stop watching it' : 'Stop reading it'),
      folderLine() || '',
    ] : []));
    const conn = $('#connectInbox');
    conn.hidden = !(isMac || canReadFolder);
    conn.textContent = folder ? 'Choose another folder' : isMac ? 'Watch a task inbox folder' : 'Connect a task inbox folder';
    $('#inboxHow').textContent = isMac || canReadFolder
      ? 'Or bring a feed file in by hand, or drop it onto the page. Feed files end in _possum_inbox.json.'
      : 'In Chrome or Edge, Old Possum can read a folder by itself. In this browser, bring the feed file in by hand, or drop it onto the page. Feed files end in _possum_inbox.json.';
  }
  on('inbox', () => { if (dlg.open) { renderInbox(); renderPages(); } });
  on('timesheet', () => { if (dlg.open) renderPages(); });
  $('#connectInbox').addEventListener('click', async () => {
    const results = await connectFolder();
    if (results) reportBrought(results.length ? results : [{ error: `No task inbox files in “${state.inbox.folder}” yet. They end in _possum_inbox.json.` }], openPost);
  });
  $('#bringInTasks').addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    const results = [];
    for (const file of files) {
      try {
        results.push(bringIn(await file.text(), { name: file.name, source: 'file' }));
      } catch (err) {
        results.push({ error: err.message, name: file.name });
      }
    }
    reportBrought(results, openPost);
  });

  // ── Your buddy ──
  $('#setName').addEventListener('input', (e) => update('profile', (s) => { s.profile.name = cleanText(e.target.value, 24); }));

  // Beasts you haven't earned yet show as locked: they come from bestiary cards.
  function renderBeasts() {
    const box = $('#beastPicker');
    box.replaceChildren(
      ...BEAST_LIST.map((b) => {
        const mine = state.unlocks.beasts.includes(b.id);
        return el(
          'button',
          {
            class: 'coat', type: 'button', role: 'radio',
            'aria-checked': String(state.profile.beast === b.id),
            'aria-disabled': String(!mine),
            onclick: () => {
              if (!mine) return toast(`The ${b.name} comes from a bestiary card. Keep finishing sessions to turn one over.`, { timeout: 4500 });
              update('profile', (s) => { s.profile.beast = b.id; });
              renderBeasts();
              renderCoats();
            },
          },
          el('span', { class: 'pic' }, buddyPreview(b.id, state.profile.coat)),
          b.name,
          mine ? null : el('span', { class: 'lock' }, 'From a bestiary card'),
        );
      }),
    );
  }

  function renderCoats() {
    $('#coatBox').hidden = state.profile.beast !== 'cat';
    if (state.profile.beast !== 'cat') return;
    const box = $('#coatPicker');
    box.replaceChildren(
      ...COAT_LIST.map((c) => {
        const mine = state.unlocks.coats.includes(c.id);
        return el(
          'button',
          {
            class: 'coat', type: 'button', role: 'radio', 'aria-checked': String(state.profile.coat === c.id),
            'aria-disabled': String(!mine),
            onclick: () => {
              if (!mine) return toast(`The ${c.name} coat comes from a bestiary card.`, { timeout: 3500 });
              update('profile', (s) => { s.profile.coat = c.id; });
              renderCoats();
            },
          },
          el('span', { class: 'pic' }, buddyPreview('cat', c.id)),
          c.name,
          mine ? null : el('span', { class: 'lock' }, 'From a card'),
        );
      }),
    );
  }

  // ── Sorting notes with Claude: the key lives in its own storage, not in state ──
  function renderClaudeKey() {
    const key = getKey();
    $('#setClaudeKey').value = '';
    $('#setClaudeKey').placeholder = key ? 'saved; paste a new one to replace it' : 'paste it here';
    $('#claudeKeyNote').textContent = key ? `A key ending in ${key.slice(-4)} is saved in this browser.` : 'No key saved. Notes are sorted here in your browser.';
    $('#forgetClaudeKey').hidden = !key;
  }
  $('#setClaudeKey').addEventListener('change', (e) => {
    const key = e.target.value.trim();
    if (!key) return;
    setKey(key);
    renderClaudeKey();
    toast('Key saved in this browser. “Pour out your notes” can now sort with Claude.', { timeout: 4000 });
  });
  $('#forgetClaudeKey').addEventListener('click', () => {
    setKey('');
    renderClaudeKey();
    toast('Key forgotten.', { timeout: 2500 });
  });

  // ── Backdrop ── parchment for everyone; the starry vault once its card turns up.
  function renderBackdrops() {
    const box = $('#backdropPicker');
    box.replaceChildren(
      ...BACKDROP_LIST.map((b) => {
        const mine = state.unlocks.backdrops.includes(b.id);
        return el(
          'button',
          {
            class: 'backdrop', type: 'button', role: 'radio',
            'aria-checked': String(state.scene.backdrop === b.id),
            'aria-disabled': String(!mine),
            onclick: () => {
              if (!mine) return toast(`${b.name} comes from a bestiary card.`, { timeout: 4000 });
              update('scene', (s) => { s.scene.backdrop = b.id; });
              renderBackdrops();
            },
          },
          el('span', { class: `swatch ${b.id}`, 'aria-hidden': 'true' }),
          el('span', {}, b.name),
          mine ? null : el('span', { class: 'lock' }, 'Locked: from a bestiary card'),
        );
      }),
    );
  }

  // ── Timer ──
  const num = (sel, key, lo, hi) =>
    $(sel).addEventListener('change', (e) => {
      const v = clamp(Math.round(+e.target.value || 0), lo, hi);
      e.target.value = v;
      update('timer', (s) => { s.timer[key] = v; });
      timer.refreshDurations();
    });
  num('#setFocus', 'focus', 1, 240);
  num('#setShort', 'short', 1, 60);
  num('#setLong', 'long', 1, 120);
  num('#setEvery', 'longEvery', 1, 12);
  $('#setAutoBreak').addEventListener('change', (e) => update('timer', (s) => { s.timer.autoBreak = e.target.checked; }));
  $('#setAutoFocus').addEventListener('change', (e) => update('timer', (s) => { s.timer.autoFocus = e.target.checked; }));

  // ── Deep focus and meetings ──
  const field = (sel, topic, path, lo, hi) =>
    $(sel).addEventListener('change', (e) => {
      const v = clamp(Math.round(+e.target.value || 0), lo, hi);
      e.target.value = v;
      update(topic, (s) => { s[path[0]][path[1]] = v; });
    });
  field('#setBell', 'deep', ['deep', 'bell'], 5, 240);
  field('#setLimit', 'deep', ['deep', 'limit'], 10, 240);
  field('#setMeetLong', 'meeting', ['meeting', 'longAfter'], 5, 240);
  field('#setMeetRest', 'meeting', ['meeting', 'breakMin'], 1, 30);
  $('#setMeetBreak').addEventListener('change', (e) => update('meeting', (s) => { s.meeting.offerBreak = e.target.checked; }));

  // ── Quiet my Mac ── (the Mac app runs the shortcuts; see mac/Sources/OldPossum/Quiet.swift)
  $('#setQuiet').addEventListener('change', (e) => {
    update('quiet', (s) => { s.quiet.on = e.target.checked; });
    if (e.target.checked) checkQuiet();
  });
  $('#setQuietWhen').addEventListener('change', (e) => update('quiet', (s) => { s.quiet.meetingsOnly = e.target.value === 'meetings'; }));
  const shortcutName = (sel, key) => $(sel).addEventListener('change', (e) => {
    const v = cleanText(e.target.value, 80);
    e.target.value = v;
    update('quiet', (s) => { s.quiet[key] = v; });
  });
  shortcutName('#setQuietOn', 'onName');
  shortcutName('#setQuietOff', 'offName');
  async function checkQuiet() {
    const note = $('#quietNote');
    note.textContent = 'Looking in your Shortcuts…';
    try {
      const names = new Set(await listShortcuts());
      const missing = [state.quiet.onName, state.quiet.offName].filter((n) => !names.has(n));
      note.textContent = !missing.length
        ? 'Found both shortcuts. Your Mac goes quiet when you start, and comes back when you stop.'
        : `Can’t find ${missing.map((n) => `“${n}”`).join(' or ')} in your Shortcuts yet. Make ${missing.length === 1 ? 'it' : 'them'} as below, named exactly so.`;
    } catch (err) {
      note.textContent = err.message || 'Couldn’t look in your Shortcuts.';
    }
  }
  $('#checkQuiet').addEventListener('click', checkQuiet);

  // ── Timesheet ──
  $('#setTimesheet').addEventListener('change', (e) => update('timesheet', (s) => { s.timesheet.on = e.target.checked; }));

  // ── Categories ──
  function renderCategories() {
    const box = $('#catEditor');
    box.replaceChildren(
      ...state.categories.map((c) => {
        const row = el(
          'div',
          { class: 'cat-edit' },
          el('input', { name: 'color', type: 'color', value: c.color || PROJECT_COLORS[0], 'aria-label': `Colour for ${c.name}` }),
          el('input', { name: 'name', type: 'text', value: c.name, maxlength: '30', 'aria-label': 'Name' }),
          el('button', {
            class: 'icon-btn', type: 'button', title: 'Remove', 'aria-label': `Remove ${c.name}`,
            disabled: state.categories.length <= 1,
            onclick: () => {
              update('categories', (s) => {
                s.categories = s.categories.filter((x) => x.id !== c.id);
                if (s.category === c.id) s.category = s.categories[0].id;
              });
              renderCategories();
            },
          }, icon('x')),
          el('input', { name: 'note', class: 'note', type: 'text', value: c.note || '', maxlength: '80', placeholder: 'What this project is about (optional)', 'aria-label': 'Description' }),
        );
        row.addEventListener('input', (e) => {
          const f = e.target.name;
          if (!f) return;
          update('categories', (s) => {
            const cat = s.categories.find((x) => x.id === c.id);
            if (!cat) return;
            cat[f] = f === 'name' ? cleanText(e.target.value, 30) || 'Untitled' : f === 'note' ? cleanText(e.target.value, 80) : e.target.value;
            if (f === 'color' && !/^#[0-9a-f]{6}$/i.test(cat.color)) cat.color = PROJECT_COLORS[0];
          });
        });
        return row;
      }),
    );
  }
  $('#addCategory').addEventListener('click', () => {
    update('categories', (s) => { s.categories.push({ id: uid(), name: 'New project', color: PROJECT_COLORS[s.categories.length % PROJECT_COLORS.length], prop: 'laptop', note: '', notes: '' }); });
    renderCategories();
    $('#catEditor').lastElementChild?.querySelector('input[name="name"]')?.select();
  });

  $('#setArchive').addEventListener('change', (e) => {
    const v = clamp(Math.round(+e.target.value || 7), 1, 60);
    e.target.value = v;
    update('planner', (s) => { s.planner.archiveAfter = v; });
  });

  // ── Countdown ──
  $('#setCountOn').addEventListener('change', (e) => update('countdown', (s) => { s.countdown.on = e.target.checked; }));
  $('#setCountLabel').addEventListener('input', (e) => update('countdown', (s) => { s.countdown.label = cleanText(e.target.value, 40); }));
  $('#setCountDate').addEventListener('change', (e) => {
    update('countdown', (s) => {
      s.countdown.date = e.target.value;
      if (e.target.value) s.countdown.on = true;
    });
    $('#setCountOn').checked = state.countdown.on;
  });

  // ── Chatter ──
  $('#setTalks').addEventListener('change', (e) => update('chatter', (s) => { s.catTalks = e.target.checked; }));
  $('#setMessages').addEventListener('input', (e) => {
    const lines = e.target.value.split('\n').map((l) => cleanText(l, 120)).filter(Boolean);
    update('chatter', (s) => { s.messages = lines.length ? lines : [...DEFAULT_MESSAGES]; });
  });

  // ── Sound & alerts ──
  $('#setSound').addEventListener('change', (e) => update('sound', (s) => { s.sound.on = e.target.checked; }));
  $('#setVolume').addEventListener('input', (e) => update('sound', (s) => { s.sound.volume = +e.target.value; }));
  $('#testSound').addEventListener('click', () => play('break'));
  $('#setNotify').addEventListener('change', async (e) => {
    if (!e.target.checked) return update('notify', (s) => { s.notify = false; });
    // In the Mac app, macOS asks for permission itself.
    if (isMac) {
      update('notify', (s) => { s.notify = true; });
      return sendMac({ type: 'askNotify' });
    }
    if (!('Notification' in window)) {
      e.target.checked = false;
      return toast("This browser doesn't support desktop notifications.");
    }
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    const ok = perm === 'granted';
    e.target.checked = ok;
    update('notify', (s) => { s.notify = ok; });
    if (!ok) toast('Notifications are blocked for this site in your browser settings.');
  });

  // ── Look ──
  $('#setTheme').addEventListener('change', (e) => update('theme', (s) => { s.theme = e.target.value; }));
  $('#setTime').addEventListener('change', (e) => update('scene', (s) => { s.scene.time = e.target.value; }));

  // ── Data ──
  $('#exportData').addEventListener('click', () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `pomocat-backup-${dayKey()}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importData').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      // A task inbox feed picked here by mistake: bring it in as letters instead.
      let data = null;
      try { data = JSON.parse(text); } catch { /* importData says what's wrong */ }
      if (data && data.app !== 'pomocat' && Array.isArray(data.tasks)) {
        reportBrought([bringIn(text, { name: file.name, source: 'file' })], openPost);
        return;
      }
      importData(text);
      fill();
      toast('Backup imported.');
    } catch (err) {
      toast(err.message || "Couldn't read that file.");
    }
  });
  $('#resetData').addEventListener('click', () => {
    if (!confirm('Start a fresh book? This deletes your tasks, notes, tallies and settings in this browser.')) return;
    resetAll();
    location.reload();
  });

  return { fill };
}
