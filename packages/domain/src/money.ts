/** Money is a whole number of pesewas. No floating point. Copied in part from Counter. */
export function whole(n: number, what: string): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what} must be a whole number, zero or more`);
  return n;
}

export const total = (amounts: readonly number[]): number => amounts.reduce((a, b) => whole(a + whole(b, 'amount'), 'total'), 0);

/** A share in basis points (1500 = 15%), rounded half up. */
export const percentOf = (amount: number, bps: number): number =>
  Number((2n * BigInt(whole(amount, 'amount')) * BigInt(whole(bps, 'rate')) + 10000n) / 20000n);

/** "20" or "20.5" as pesewas. Null when it is not an amount. */
export function toPesewas(text: string): number | null {
  const m = /^(\d{1,12})(?:\.(\d{0,2}))?$/.exec(text.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

/** 6000 → "GH₵60", 6050 → "GH₵60.50". */
export function formatCedis(pesewas: number): string {
  whole(pesewas, 'amount');
  const rest = pesewas % 100;
  return `GH₵${Math.floor(pesewas / 100).toLocaleString('en-GB')}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}
