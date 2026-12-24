import { DataSet, RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity';

export const INAPPROPRIATE = 'Inappropriate language';

// These are ordinary cricket talk ("a hooker", "a sexy cover drive").
const CRICKET_TERMS = ['hooker', 'sex'];
const dataset = new DataSet()
  .addAll(englishDataset)
  .removePhrasesIf((phrase) => CRICKET_TERMS.includes(phrase.metadata?.originalWord))
  .build();
const profanity = new RegExpMatcher({
  ...dataset,
  whitelistedTerms: [...dataset.whitelistedTerms, 'cummins', 'dickie', 'cock-a-hoop', 'tit for tat'],
  ...englishRecommendedTransformers,
});

// Whole words only, so "Gandhi", "gandi bowling", "chhod do" (leave it) and "chakka" (a six) pass.
const HINGLISH_ABUSE = new RegExp(`\\b(?:${[
  'ma+d[ae]r ?ch[o]+[dt]', '(?:behen|bahen|bhen|ben|ban) ?chod', 'mc', 'bc', 'mcbc', 'bsdk', 'bkl', 't?mkc',
  'bhosa?d(?:i|ike|ika|iwala|iwale|a|e|k)?',
  'ch(?:u|oo)ti?y(?:a|e|o|on|apa)', 'chu+t', 'choot', 'chodu', 'chudai',
  'gaa?nd(?:u|oo|fat)?', 'lund', 'la[uvw]d[aeou]', 'lo+d[aeu]', 'jha+ntu?',
  'ra+ndi', 'rndi', 'hara+m(?:i|khor|zaa?d[aei])', 'kam(?:i|ee)n(?:a|e|on)', 'kutt(?:a|e|on|iya)', 'kutiya', 'suar',
  'bhad[vw][aeo]', 'hij(?:da|de|ra|re)', 'teri (?:maa?|behe?n|bhen) k[iae]',
].join('|')})\\b`, 'i');
// Written without nukta or chandrabindu, which are normalised away before matching.
const DEVANAGARI_ABUSE = new RegExp(`(?<![\\p{L}\\p{M}])(?:${[
  'मादरचो[दत]', '(?:बहन|बहिन|भेन) ?चोद', 'भोसड(?:ी|ा|े|ीके|ीवाले|ीवाला)', 'चू?ु?तिय(?:ा|े|ों|ापा)', 'चूत', 'चोदू',
  'गांड(?:ू)?', 'लंड', 'लौड(?:ा|े|ू)', 'लोड(?:ा|े|ू)', 'रं?ण?्?डी', 'हराम(?:ी|खोर|जाद(?:ा|े|ी))',
  'कमीन(?:ा|े|ी)', 'कुत्त(?:ा|े|ों)', 'कुतिया', 'भडव(?:ा|े)', 'झांट(?:ू)?',
].join('|')})(?![\\p{L}\\p{M}])`, 'u');
const THREATS = /\b(?:kys|kill (?:your ?self|urself)|go (?:and )?die|hope you die)\b/i;
const LINK = /(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|xyz|io|ru|ly)\b/i;
// The limits are generous so that cheering such as "SIXXXXXX!!!" still gets through.
const FLOOD = /(\S)\1{19,}|\b(\w+)\b(?:\W+\2\b){7,}/iu;
const SPACED_LETTERS = /\b(?:\w[\s.*_-]+){2,}\w\b/g;

const reject = (reason) => ({ allowed: false, reason });

// Undoes common disguises such as "gaaaandu", "g@ndu" and "ch*tiya".
function hasHindiAbuse(text) {
  const plain = text
    .replace(/(\p{L})\1{2,}/gu, '$1')
    .replace(/@/g, 'a').replace(/\$/g, 's').replace(/0/g, 'o')
    .replace(/\u093C/g, '').replace(/\u0901/g, '\u0902');
  return ['u', 'a'].some((vowel) => HINGLISH_ABUSE.test(plain.replace(/\*/g, vowel))) || DEVANAGARI_ABUSE.test(plain);
}

/**
 * Screens a chat message without any network call.
 * @param {string} text Trimmed message text.
 * @returns {{ allowed: boolean, reason: string|null }}
 */
export function screenMessage(text) {
  // Invisible characters and "s p a c e d" letters are common ways around word filters.
  const visible = text.normalize('NFKC').replace(/\p{Cf}/gu, '');
  if (!visible.trim()) return reject('Message is empty');
  if (LINK.test(visible)) return reject('Links are not allowed in match chat');
  if (FLOOD.test(visible)) return reject('Message looks like spam');

  const joined = visible.replace(SPACED_LETTERS, (run) => run.replace(/[\s.*_-]+/g, ''));
  const abusive = [visible, joined].some((candidate) => profanity.hasMatch(candidate)
    || hasHindiAbuse(candidate) || THREATS.test(candidate));
  return abusive ? reject(INAPPROPRIATE) : { allowed: true, reason: null };
}
