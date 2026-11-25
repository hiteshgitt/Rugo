import { AppError } from '../../shared/errors';

export const REQUEST_STATES = [
  'NEW',
  'CLARIFYING',
  'READY',
  'EXECUTION_APPROVED',
  'SOURCING',
  'OPTIONS_READY',
  'PURCHASE_APPROVED',
  'FULFILLING',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** States staff can move to directly. EXECUTION_APPROVED is reachable only by recording an approval. */
export const MANUAL_TARGETS = ['CLARIFYING', 'READY', 'SOURCING', 'OPTIONS_READY', 'CANCELLED', 'FAILED'] as const;
export const CLOSE_REASONS = [
  'customer_cancelled',
  'no_provider_found',
  'customer_unreachable',
  'unsupported',
  'duplicate',
  'safety_concern',
  'service_not_delivered',
] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

/** PURCHASE_APPROVED, FULFILLING and COMPLETED need an approval, a provider confirmation and an outcome. */
const NEXT: Record<RequestState, readonly RequestState[]> = {
  NEW: ['CLARIFYING', 'READY', 'CANCELLED', 'FAILED'],
  CLARIFYING: ['READY', 'CANCELLED', 'FAILED'],
  READY: ['CLARIFYING', 'EXECUTION_APPROVED', 'CANCELLED', 'FAILED'],
  EXECUTION_APPROVED: ['CLARIFYING', 'SOURCING', 'CANCELLED', 'FAILED'],
  SOURCING: ['CLARIFYING', 'OPTIONS_READY', 'CANCELLED', 'FAILED'],
  OPTIONS_READY: ['CLARIFYING', 'SOURCING', 'PURCHASE_APPROVED', 'CANCELLED', 'FAILED'],
  PURCHASE_APPROVED: ['OPTIONS_READY', 'FULFILLING', 'CANCELLED', 'FAILED'],
  FULFILLING: ['OPTIONS_READY', 'COMPLETED', 'CANCELLED', 'FAILED'],
  COMPLETED: [],
  CANCELLED: [],
  FAILED: [],
};

export const nextStates = (from: RequestState): readonly RequestState[] => NEXT[from];
export const isEditable = (state: RequestState): boolean => state === 'NEW' || state === 'CLARIFYING';

export function assertTransition(from: RequestState, to: RequestState): void {
  if (!NEXT[from].includes(to)) throw new AppError('INVALID_TRANSITION', `Cannot move from ${from} to ${to}`);
}
