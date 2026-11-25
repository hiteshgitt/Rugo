import { AppError } from '../../shared/errors';

/** Normalises an Indian mobile number to E.164. Other countries are out of pilot scope. */
export function normalizeIndianMobile(input: string): string {
  const compact = input.trim().replace(/[\s().-]/g, '');
  const match = /^(?:\+91|0091|91|0)?([6-9]\d{9})$/.exec(compact);
  if (!match?.[1]) throw new AppError('VALIDATION_FAILED', 'Enter a valid Indian mobile number');
  return `+91${match[1]}`;
}
