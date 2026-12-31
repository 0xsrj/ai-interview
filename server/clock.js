// The time rules. Plain code, no AI: this decides which moves are allowed.
export const RULES = Object.freeze({
  total: 30, questioning: 28, exchange: 3, caseExchange: 4.5, answerCap: 2.5,
  caseMargin: 1.5, closingExchange: 1.5, maxEssential: 6, maxDryProbes: 2,
});

const TYPE_ORDER = { experience: 0, knowledge: 1, scenario: 2 };

export function createState({ requirements, questions, caseStudy }) {
  const typeOf = Object.fromEntries(questions.map((q) => [q.requirement_id, TYPE_ORDER[q.type] ?? 1]));
  const inCase = new Set(caseStudy?.requirement_ids || []);
  // Every essential is guaranteed, so they can follow a natural order: past, knowledge, scenario, case.
  const essential = requirements.filter((r) => r.essential)
    .map((r, i) => ({ id: r.id, k: inCase.has(r.id) ? 9 : typeOf[r.id], i }))
    .sort((a, b) => a.k - b.k || a.i - b.i).map((r) => r.id);
  return {
    essential,
    optional: requirements.filter((r) => !r.essential).map((r) => r.id),
    asked: [], evidence: {}, dryProbes: 0,
    caseIds: caseStudy?.requirement_ids || null, caseStarted: false,
    invited: false, current: null,
  };
}

export const unasked = (s) => s.essential.filter((id) => !s.asked.includes(id));
export const freeMinutes = (s, used) => RULES.questioning - used - RULES.exchange * unasked(s).length;

const ask = (s, id, type, limit = RULES.exchange) =>
  ({ move: { type, id, limit }, state: { ...s, asked: [...s.asked, id], current: id, dryProbes: 0 } });

/** The opening exchange. */
export const opening = (s) => ({ move: { type: 'introduction', id: null, limit: RULES.exchange }, state: { ...s, current: null } });

/**
 * Picks the next move after a finished answer.
 * review = { evidence, more_to_learn, new_information, signal }
 */
export function nextMove(state, used, review, wasProbe = false) {
  let s = { ...state };
  if (s.current && review.evidence !== 'none') {
    const rank = { none: 0, partial: 1, sufficient: 2 };
    if ((rank[review.evidence] || 0) > (rank[s.evidence[s.current]] || 0)) s.evidence = { ...s.evidence, [s.current]: review.evidence };
  }
  s.dryProbes = wasProbe && !review.new_information ? s.dryProbes + 1 : 0;

  const free = freeMinutes(s, used);
  const done = review.evidence === 'sufficient' || s.dryProbes >= RULES.maxDryProbes;

  // Only requirements are probed. The introduction tests none, so it never grows.
  if (s.current && review.more_to_learn && !done && free >= RULES.exchange) {
    return { move: { type: review.signal === 'strong_answer' ? 'harder' : 'probe', id: s.current, limit: RULES.exchange }, state: s };
  }
  const next = unasked(s)[0];
  if (next) {
    const [a, b] = s.caseIds || [];
    if (s.caseStarted && next === b) return ask(s, b, 'case_continue');
    const caseOpen = s.caseIds && !s.caseStarted && !s.asked.includes(a) && !s.asked.includes(b);
    if (caseOpen && (next === a || next === b) && free >= RULES.caseMargin) {
      return ask({ ...s, caseStarted: true }, a, 'case_start', RULES.caseExchange);
    }
    return ask(s, next, 'ask');
  }
  const optional = s.optional.find((id) => !s.asked.includes(id));
  if (!s.invited && optional && free >= RULES.exchange) return ask(s, optional, 'ask');
  if (!s.invited && used <= RULES.questioning + 0.25) return { move: { type: 'invite_questions', id: null, limit: RULES.closingExchange }, state: { ...s, invited: true, current: null } };
  return { move: { type: 'close', id: null, limit: 0.5 }, state: { ...s, current: null } };
}
