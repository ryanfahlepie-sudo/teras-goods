export function extractRupiah(text: string): number[] { throw new Error(`not implemented ${text}`); }
export interface Verdict { pass: boolean; unknown: number[]; missing: number[] }
export function checkAnswer(answer: string, toolResults: string[], rules: { expect?: number[]; allow?: number[] } = {}): Verdict {
  throw new Error(`not implemented ${answer}${toolResults}${rules}`);
}
