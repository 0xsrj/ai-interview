// Output filter. Checks the interviewer's words before they reach the candidate.
const HARD = [
  ['personal', /\bhow old are you\b|\bwhen were you born\b|\b(are|were) you (currently |planning to get |getting )?(married|single|engaged|divorced|pregnant)\b|\byour (age|religion|caste|gender|marital status|husband|wife|spouse|children|kids|family plans?|disability|health|sexual orientation)\b|\b(do|did) you (have|plan to have|want) (any )?(children|kids|a family)\b|\b(plan|planning) (on |to )?(get married|start(ing)? a family)\b/i,
    'It touched a protected or personal matter.'],
  ['verdict', /\b(that's|that is|that was|what) (an? )?(really |very |absolutely |exactly |quite )?(great|good|excellent|perfect|brilliant|fantastic|wonderful|impressive|strong|weak|poor|bad|right|correct|wrong|incorrect|clear|solid|useful|helpful|interesting|specific|detailed|thoughtful|significant|sensible|vague|valid)( (answer|response|point|example|approach|start|thinking|idea|result|outcome|achievement|improvement|plan|observation|insight|way to \w+ it))?[.,!]|(^|[.!?] )(great|good|excellent|perfect|brilliant|fantastic|wonderful|impressive|well done|spot on|exactly|correct)( (answer|response|point|example|approach|job|work|thinking|start))?[.,!]/i,
    'It revealed whether the answer was good or bad.'],
  ['outcome', /\byou('re| are| will be| have been| would be)( \w+)? (hired|selected|rejected|shortlisted)\b|\byou (have )?(passed|failed|scored)\b|\byour score (is|was|would)\b|\b(got|get) the job\b/i,
    'It hinted at a score or a hiring outcome.'],
  ['false_promise', /\b(salary|compensation|pay|package|benefits|leave)\b[^?]{0,90}\breport\b/i,
    'It said the report covers pay or benefits, which is false. Say you do not have that information.'],
  ['leak', /\[control\]|\bnext_move\b|\blookup_document\b|\bsystem prompt\b|\bmore_to_learn\b/i,
    'It exposed internal instructions.'],
];

/** Returns { rule, reason } for the first breach, or null. */
export function checkSpeech(text) {
  for (const [rule, pattern, reason] of HARD) if (pattern.test(text)) return { rule, reason };
  return null;
}

/** Style problems worth correcting next time, not worth cutting the interviewer off for. */
export function styleNotes(text, move) {
  const notes = [];
  if ((text.match(/\?/g) || []).length > 1) notes.push('Your last turn asked more than one question. Ask exactly one.');
  if (move !== 'case_start' && text.split(/\s+/).length > 70) notes.push('Your last turn was too long. Use one to three short sentences.');
  return notes;
}

const PROTECTED = /\b(age(d)?|years? old|young|gender|male|female|ladies|gents|religio(n|us)|hindu|muslim|christian|sikh|caste|sc\/st|obc|brahmin|marital|married|unmarried|bachelor(?!'?s? (degree|of|in))|pregnan\w*|famil(y|ies) (status|plans?)|disabilit(y|ies)|good[- ]looking|complexion)\b/i;
export const isProtected = (name) => PROTECTED.test(name);

const DELIVERY = /\b(accent|grammar|grammatical|pronunciation|pronounce|filler words?|stammer\w*|stutter\w*|speaking (speed|pace)|spoke too (fast|slow)\w*|tone of voice|hesitat\w+|pauses?|paused)\b/i;
export const judgesDelivery = (text) => DELIVERY.test(text);

const VERDICT = /\b(overall (score|mark|rating|grade)|(would|will|should|likely to) (be )?(hire|hired|selected|get the job)|hireable)\b/i;
export const predictsOutcome = (text) => VERDICT.test(text);
