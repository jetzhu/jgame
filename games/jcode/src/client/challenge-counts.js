// Counting a child's challenges for parents (the Challenges card on a child's page).

/** A challenge's state for a parent, from its status: solved, trying (tried, not solved) or shown (gave up: answer shown). */
export function stateOf(s) {
  if (!s || !s.tries) return null;
  if (s.solved) return 'solved';
  return s.revealed ? 'shown' : 'trying';
}

/** The numbers for one list of challenge ids. */
export function countsOf(ids, c) {
  const out = { total: ids.length, solved: 0, first: 0, trying: 0, shown: 0 };
  for (const id of ids) {
    const st = stateOf(c[id]);
    if (st) out[st]++;
    if (st === 'solved' && c[id].first) out.first++;
  }
  return out;
}
