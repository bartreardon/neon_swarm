// The high-score table: the top 10, each with three initials, kept in this browser (localStorage).
// Also the initials entry, arcade style: three letters and an OK, driven by actions, typing or taps.
const KEY = 'neonSwarmScores', INITIALS_KEY = 'neonSwarmInitials', SIZE = 10;
export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function load() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (Array.isArray(t)) return t.filter((e) => e && typeof e.s === 'number').slice(0, SIZE);
  } catch { /* a damaged table starts again */ }
  const old = +localStorage.getItem('neonSwarmHi') || 0; // the single high score from before the table
  return old > 0 ? [{ n: '???', s: old, w: 0 }] : [];
}

let table = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(table));

export const scores = {
  get table() { return table; },
  get best() { return table[0]?.s ?? 0; },
  // where a score would go (1-10), or 0 if it doesn't make the table
  rankOf(score) {
    if (score <= 0) return 0;
    const i = table.findIndex((e) => score > e.s);
    const at = i < 0 ? table.length : i;
    return at < SIZE ? at + 1 : 0;
  },
  add(n, s, w) {
    const rank = this.rankOf(s);
    if (!rank) return 0;
    table.splice(rank - 1, 0, { n, s, w });
    table = table.slice(0, SIZE);
    save();
    localStorage.setItem(INITIALS_KEY, n);
    return rank;
  },
  clear() { table = []; save(); },
};

// Initials entry. Positions 0-2 are the letters, 3 is OK. It starts with the last initials used, so a
// returning player can just confirm. done is set once OK is chosen.
export function createEntry() {
  const last = localStorage.getItem(INITIALS_KEY) || 'AAA';
  const E = {
    letters: [...last.padEnd(3, 'A').slice(0, 3)].map((c) => Math.max(0, LETTERS.indexOf(c))),
    pos: 0,
    done: false,
    get initials() { return E.letters.map((i) => LETTERS[i]).join(''); },
    change(slot, dir) { // dir +1 = next letter (up), -1 = previous
      if (E.done || slot > 2) return;
      E.pos = slot;
      E.letters[slot] = (E.letters[slot] + dir + LETTERS.length) % LETTERS.length;
    },
    select(slot) { if (!E.done) { if (slot === 3) E.done = true; else E.pos = slot; } }, // a click or tap: OK finishes
    confirm() { if (!E.done) { if (E.pos < 3) E.pos++; else E.done = true; } },
    back() { if (!E.done && E.pos > 0) E.pos--; },
    type(ch) {
      const i = LETTERS.indexOf(ch);
      if (E.done || i < 0 || E.pos > 2) return;
      E.letters[E.pos] = i;
      E.pos++;
    },
    // one frame of input: letters typed on a keyboard win over everything else that frame (W and S are
    // also up and down, and typing them mustn't change a letter as well)
    handle(actions, typed) {
      if (typed.length) { for (const ch of typed) E.type(ch); return; }
      if (actions.has('up')) E.change(E.pos, 1);
      if (actions.has('down')) E.change(E.pos, -1);
      if (actions.has('left')) E.pos = Math.max(0, E.pos - 1);
      if (actions.has('right')) E.pos = Math.min(3, E.pos + 1);
      if (actions.has('start')) E.confirm();
      if (actions.has('back')) E.back();
    },
  };
  return E;
}
