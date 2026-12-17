// Does a prompt you typed say you're stepping away ("I'm going to sleep",
// "I won't be around tonight")? Plain text matching, no model calls.
//
// Being wrong in the "away" direction is the worse mistake (you'd vanish into the
// Town Hall while still here), so this is deliberately strict:
// - only your own words count: pasted blocks, code, quotes and quoted lines are removed;
// - each clause is checked on its own, and a clause is skipped if it is a question,
//   hypothetical or reported ("if", "when", "let's say the user says ..."), negated,
//   or talks about the app ("feature", "character", "villager", "user", ...);
// - only first-person leaving phrases match (going to sleep or bed, away for the night,
//   logging off, a plain "good night"); "carry on without me" alone doesn't, since
//   people say that about approvals, not about leaving.
// Your next prompt in any session brings you back, so a rare miss corrects itself.

// What may follow a leaving phrase in the same clause: nothing, or a time word.
// ("I'm going to sleep on it" or "go to sleep mode" don't count.)
const AFTER = String.raw`(?=$| now\b| soon\b| tonight\b| early\b| for (?:the|a|an|\d|a few|some|tonight|today)| until\b| till\b| so\b| and\b| then\b)`;
const I_AM = String.raw`\b(?:i'm|im|i am)`;
const I_WILL = String.raw`\b(?:i'll|ill|i will|i'm going to|im going to|i am going to)`;
const LEAVING = [
  // i'm going to sleep / i am planning to go to bed / i'm off to bed / heading to bed
  new RegExp(I_AM + String.raw` (?:going|gonna|planning|about|off|heading|getting ready)(?: to)?(?: go| head)?(?: off)? to (?:sleep|bed)` + AFTER),
  new RegExp(I_WILL + String.raw` (?:go|head) (?:to )?(?:sleep|bed)` + AFTER),
  // i'll be away / offline / gone, only with how long: "for the night", "until tomorrow", "tonight"
  new RegExp(I_WILL + String.raw` be (?:away|offline|gone|out)(?: for (?:the (?:night|day|evening|weekend|rest of the day)|a (?:few|couple)[a-z ]* hours|\d+ hours?|tonight)| until (?:tomorrow|morning|the morning)| tonight| overnight)\b`),
  new RegExp(I_AM + String.raw` (?:away|offline|out|off|gone) (?:for the (?:night|day|evening|weekend)|until (?:tomorrow|morning)|tonight|overnight)\b`),
  // i'm logging off / signing off (for the night), as the whole clause or with a time word
  new RegExp(I_AM + String.raw` (?:logging|signing|heading) (?:off|out)` + AFTER),
  // "good night" / "goodnight", as a whole clause
  /^(?:(?:ok|okay|alright|right|anyway|ok then),? )?(?:good ?night|nighty night)(?: all| everyone| claude)?$/,
];
// "i won't be around / available / at my desk", with nothing after but a time word.
const NOT_AROUND = new RegExp(String.raw`\bi (?:won't|wont|will not) be (?:around|available|at (?:my|the) (?:desk|computer|laptop|pc))` + AFTER);

// A clause with any of these is about something else: hypothetical, reported,
// or about the app itself.
const OFF_TOPIC = /\b(?:if|when|whenever|unless|once|says?|said|saying|suppose|supposing|example|e\.g|imagine|pretend|let's say|should the|user|users|feature|character|villager|human|persona|test|tests|phrase|prompt|regex|app|game)\b/;
const NEGATED = /\b(?:not|never|no)\b|n't\b/;

// Text you typed, without pasted or quoted material.
export function ownWords(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<([a-z_-]+)[^>]*>[\s\S]*?<\/\1[^>]*>/gi, ' ') // <pasted_content>...</pasted_content>, <command-...>
    .replace(/<[^>]+>/g, ' ')
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/"[^"\n]*"|“[^”\n]*”/g, ' ')
    .split('\n').filter((l) => !/^\s*>/.test(l)).join('\n');
}

export function saysAway(text) {
  const words = ownWords(text).toLowerCase().replace(/[’‘]/g, "'");
  if (!words.trim()) return false;
  // Clauses, each with what ended it: "," "." "!" "?" ";" ":" or a line break.
  for (const m of words.matchAll(/([^,.!?;:\n]+)([,.!?;:\n]|$)/g)) {
    const clause = m[1].trim().replace(/\s+/g, ' ');
    if (!clause || m[2] === '?') continue;
    if (OFF_TOPIC.test(clause)) continue;
    if (NOT_AROUND.test(clause)) return true;
    if (NEGATED.test(clause)) continue;
    if (LEAVING.some((re) => re.test(clause))) return true;
  }
  return false;
}

// The text of a user record's message (string or text blocks).
export function promptText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
}
