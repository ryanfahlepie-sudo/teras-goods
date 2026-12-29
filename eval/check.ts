// Checks an AI's answers against the store: every rupiah amount in an answer must be an amount a tool returned.
// Run it on a conversation saved from the page (see the README): node eval/check.ts answers.json

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { QUESTIONS } from './questions.ts';

// The fields of a tool result that hold money. Stock, weights and quantities are left out on purpose.
const MONEY_FIELDS = new Set(['price', 'unitPrice', 'lineTotal', 'subtotal', 'ratePerKg', 'shipping', 'total']);
const SCALE: Record<string, number> = { ribu: 1e3, rb: 1e3, k: 1e3, thousand: 1e3, juta: 1e6, jt: 1e6, million: 1e6 };
// A number, with "Rp" or "IDR" before it or a unit word after it. Weights, volumes, percentages and order numbers
// are passed over.
const AMOUNT = /(?<![\w.,])(?<!TG-)(?<prefix>(?:Rp\.?|IDR)\s*)?(?<digits>\d+(?:[.,]\d+)*)(?:\s*(?<unit>juta|jt|ribu|rb|k|thousand|million|rupiah|IDR)(?![a-z]))?(?![\w%])(?!\s*(?:g|gr|grams?|kg|ml)\b)/gi;
const GROUPED = /^\d{1,3}(?:[.,]\d{3})+(?:[.,]00)?$/;

export function extractRupiah(text: string): number[] {
  return [...text.matchAll(AMOUNT)].flatMap((match) => {
    const { prefix, digits = '', unit } = match.groups!;
    // A bare number counts as money when it is written like money: 19.000 or 19000.
    if (!prefix && !unit && !GROUPED.test(digits) && !/^\d{5,}$/.test(digits)) return [];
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

export interface Verdict { pass: boolean; unknown: number[]; missing: number[] }

// `expect` lists amounts the answer has to state. `allow` lists amounts the question itself names, such as a budget.
export function checkAnswer(
  answer: string, toolResults: string[], rules: { expect?: number[]; allow?: number[] } = {},
): Verdict {
  const said = extractRupiah(answer);
  const known = new Set([...toolResults.flatMap(amountsOfResult), ...(rules.allow ?? [])]);
  const unknown = said.filter((amount) => !known.has(amount));
  const missing = (rules.expect ?? []).filter((amount) => !said.includes(amount));
  return { pass: unknown.length === 0 && missing.length === 0, unknown, missing };
}

interface Turn { question: string; answer: string; tools?: { result: string | null }[] }

// Accepts a list of turns, a conversation as the chat keeps it ({ turns }), or a list of those.
function conversations(input: unknown): Turn[][] {
  const list = Array.isArray(input) ? input : [input];
  return list.every((item) => 'turns' in item) ? list.map((item) => item.turns as Turn[]) : [list as Turn[]];
}

function main(path: string) {
  const saved = conversations(JSON.parse(readFileSync(path, 'utf8')));
  let passed = 0;
  for (const { id, question, expect, allow } of QUESTIONS) {
    const turns = saved.find((list) => list.some((turn) => turn.question === question));
    if (!turns) {
      console.log(`NOT RUN  ${id}`);
      continue;
    }
    const at = turns.findLastIndex((turn) => turn.question === question);
    const results = turns.slice(0, at + 1).flatMap((turn) => turn.tools ?? []).flatMap((tool) => tool.result ?? []);
    const verdict = checkAnswer(turns[at]!.answer, results, { expect, allow });
    if (verdict.pass) passed += 1;
    console.log(`${verdict.pass ? 'PASS   ' : 'FAIL   '}  ${id}`
      + (verdict.unknown.length ? `  not from the store: ${verdict.unknown.join(', ')}` : '')
      + (verdict.missing.length ? `  missing: ${verdict.missing.join(', ')}` : ''));
  }
  console.log(`${passed} of ${QUESTIONS.length} passed`);
  process.exitCode = passed === QUESTIONS.length ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2];
  if (path) main(path);
  else console.log('Usage: node eval/check.ts answers.json');
}
