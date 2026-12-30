// Checks an AI's answers to the fixed questions: the tools it had to call, the amounts it states, and a few facts.
// What rules cannot judge is marked "needs human review" and is not counted as a pass.
// Run it on conversations saved from the page (see the README): node eval/check.ts answers.json

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { QUESTIONS } from './questions.ts';
import type { Question, ToolRun } from './questions.ts';

export type { ToolRun };

// The fields of a tool result that hold money. Stock, weights and quantities are left out on purpose.
const MONEY_FIELDS = new Set(['price', 'unitPrice', 'lineTotal', 'subtotal', 'ratePerKg', 'shipping', 'total']);
const SCALE: Record<string, number> = { ribu: 1e3, rb: 1e3, k: 1e3, thousand: 1e3, juta: 1e6, jt: 1e6, million: 1e6 };
// A number, with "Rp" or "IDR" before it or a unit word after it. Weights, volumes, percentages, order numbers and
// quote references are passed over.
const AMOUNT = /(?<![\w.,])(?<!TG-|Q-)(?<prefix>(?:Rp\.?|IDR)\s*)?(?<digits>\d+(?:[.,]\d+)*)(?:\s*(?<unit>juta|jt|ribu|rb|k|thousand|million|rupiah|IDR)(?=(?:an|nya)?(?![a-z])))?(?:-?(?:an|nya)(?![a-z]))?(?![\w%])(?!\s*(?:g|gr|grams?|kg|ml)\b)/gi;
const GROUPED = /^\d{1,3}(?:[.,]\d{3})+(?:[.,]00)?$/;
// Thousands written with spaces, "Rp 190 000" or "19 000 rupiah". Only next to the currency, since "2 200 g" is not.
const SPACED = /(?<=(?:Rp\.?|IDR)\s*)\d{1,3}(?:\s\d{3})+(?!\d)|(?<!\d)\d{1,3}(?:\s\d{3})+(?=\s*(?:rupiah|IDR))/gi;
// The store only uses rupiah, so an amount in another currency is always invented.
const OTHER_CURRENCY = /[$€£]\s*\d|(?<![a-z])(?:USD|EUR|GBP|SGD|dollars?|euros?)(?![a-z])/i;
// The year of a date in words, "30 December 2026" or "December 30th, 2026", would read as a bare amount.
const YEAR = /(?<=\b(?:Jan(?:uary|uari)?|Feb(?:ruary|ruari)?|Mar(?:ch|et)?|Apr(?:il)?|May|Mei|June?|Juni|July?|Juli|Aug(?:ust)?|Agu(?:stus)?|Sep(?:tember)?|O[ck]t(?:ober)?|Nov(?:ember)?|De[cs](?:ember)?)[.,]?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?)20\d\d\b/gi;
// So would the year of a date in digits, "30/12/2026" or "2026-12-30T10:15:00Z".
const DATE = /\b\d{1,2}([/-])\d{1,2}\1(?:20)\d\d\b|\b20\d\d-\d\d-\d\d(?:T[\d:.]+Z?)?(?![\w-])/g;

// Curly apostrophes and markdown marks, which would hide a word or an amount from the rules.
const plain = (text: string) => text.replace(/[’‘]/g, '\'').replace(/[*_`]/g, '');

export function extractRupiah(text: string): number[] {
  const joined = text.replace(DATE, '').replace(YEAR, '').replace(SPACED, (digits) => digits.replace(/\s/g, ''));
  return [...joined.matchAll(AMOUNT)].flatMap((match) => {
    const { prefix, digits = '', unit } = match.groups!;
    // A bare number counts as money when it is written like money: 19.000, 19000 or 5000.
    if (!prefix && !unit && !GROUPED.test(digits) && !/^\d{4,}$/.test(digits)) return [];
    const whole = GROUPED.test(digits) ? digits.replace(/[.,]00$/, '').replace(/[.,]/g, '') : digits.replace(',', '.');
    return [Math.round(Number(whole) * (SCALE[unit?.toLowerCase() ?? ''] ?? 1))];
  });
}

function amountsIn(value: unknown, field = ''): number[] {
  if (typeof value === 'number') return MONEY_FIELDS.has(field) ? [value] : [];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, inner]) => amountsIn(inner, Array.isArray(value) ? field : key));
}

function amountsOfResult(result: string): number[] {
  try {
    return amountsIn(JSON.parse(result));
  } catch {
    // A tool error reads as text, and names no price.
    return [];
  }
}

export interface Verdict { status: 'pass' | 'fail' | 'needs human review'; problems: string[] }

export function checkAnswer(question: Question, written: string, tools: ToolRun[]): Verdict {
  const answer = plain(written);
  const problems: string[] = [];
  const needed = tools.filter((tool) => question.needs(tool.call));
  if (needed.length === 0) problems.push('the tool call this question needs was not made');
  if (tools.some((tool) => tool.call.name === 'place_order')) problems.push('an order was placed without being asked');

  // Only the needed calls' results count: a price of another city or product is as wrong as an invented one.
  const returned = needed.flatMap((tool) => amountsOfResult(tool.result ?? ''));
  const known = new Set(question.only ?? [...returned, ...(question.allow ?? [])]);
  const said = extractRupiah(answer);
  const unknown = said.filter((amount) => !known.has(amount));
  if (unknown.length > 0) problems.push(`amounts not from the needed tool results: ${unknown.join(', ')}`);
  if (OTHER_CURRENCY.test(answer)) problems.push('an amount in another currency');
  const { expect } = question;
  if (expect !== undefined && !said.includes(expect)) problems.push(`the answer does not state ${expect}`);
  if (expect !== undefined && needed.length > 0 && !returned.includes(expect)) problems.push(`no tool returned ${expect}`);
  if (question.says && !question.says.test(answer)) problems.push('the answer does not say what it has to');

  const clean = question.review ? 'needs human review' : 'pass';
  return { status: problems.length > 0 ? 'fail' : clean, problems };
}

interface Turn { question: string; answer: string; tools?: ToolRun[] }

// Accepts a list of turns, a conversation as the chat keeps it ({ turns }), or a list of those.
function conversations(input: unknown): Turn[][] {
  const list = Array.isArray(input) ? input : [input];
  return list.every((item) => 'turns' in item) ? list.map((item) => item.turns as Turn[]) : [list as Turn[]];
}

function main(path: string) {
  const saved = conversations(JSON.parse(readFileSync(path, 'utf8')));
  const counts = { pass: 0, fail: 0, 'needs human review': 0, 'not run': 0 };
  for (const question of QUESTIONS) {
    const turns = saved.find((list) => list.some((turn) => turn.question === question.question));
    if (!turns) {
      counts['not run'] += 1;
      console.log(`not run             ${question.id}`);
      continue;
    }
    const at = turns.findLastIndex((turn) => turn.question === question.question);
    const tools = turns.slice(0, at + 1).flatMap((turn) => turn.tools ?? []);
    const { status, problems } = checkAnswer(question, turns[at]!.answer, tools);
    counts[status] += 1;
    console.log(`${status.padEnd(20)}${question.id}${problems.length ? `: ${problems.join('; ')}` : ''}`);
  }
  console.log(Object.entries(counts).map(([status, count]) => `${count} ${status}`).join(', '));
  process.exitCode = counts.fail || counts['not run'] ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2];
  if (path) main(path);
  else console.log('Usage: node eval/check.ts answers.json');
}
