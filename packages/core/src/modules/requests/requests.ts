import { z } from 'zod';
import { hashRequest } from '../../shared/idempotency';
import type { SafeMetadata } from '../../shared/ports';
import { CLOSE_REASONS, MANUAL_TARGETS, type CloseReason, type RequestState } from './state-machine';

export interface Capability {
  id: string;
  key: string;
  category: string;
  city: string;
  pinPrefix: string;
  enabled: boolean;
  allowDiscovery: boolean;
  allowContact: boolean;
  /** Pilot default is 0. Charging arrives with Phase 3 billing rules (decision D5). */
  executionFeePaise: number;
}

/** Personal free text: stored only in the erasable service_requests table. */
export const requirementsInput = z.strictObject({
  applianceType: z.enum(['split', 'window', 'cassette', 'unknown']),
  issue: z.enum(['not_cooling', 'water_leak', 'noise', 'not_starting', 'servicing', 'other']),
  description: z.string().trim().min(5).max(1000),
  locality: z.string().trim().min(2).max(80),
  pinCode: z.string().regex(/^[1-9]\d{5}$/),
  preferredTime: z.string().trim().min(2).max(120),
});
export type Requirements = z.infer<typeof requirementsInput>;

export const createRequestInput = z.strictObject({
  customerId: z.uuid(),
  capabilityKey: z.string().max(60),
  channel: z.enum(['phone', 'in_person', 'web']),
  requirements: requirementsInput,
});
export type CreateRequestInput = z.infer<typeof createRequestInput>;

const version = z.int().positive();
export const updateRequirementsInput = z.strictObject({ version, requirements: requirementsInput });
export const transitionInput = z
  .strictObject({ version, to: z.enum(MANUAL_TARGETS), reason: z.enum(CLOSE_REASONS).optional() })
  .refine((v) => ['CANCELLED', 'FAILED'].includes(v.to) === (v.reason !== undefined), {
    path: ['reason'],
    message: 'Give a reason when cancelling or failing, and only then',
  });
export const executionApprovalInput = z.strictObject({
  version,
  feePaise: z.int().nonnegative(),
  channel: z.enum(['phone', 'in_person']),
  evidenceRef: z.string().regex(/^[A-Za-z][A-Za-z0-9:_-]{0,99}$/),
});
export const noteInput = z.strictObject({ body: z.string().trim().min(1).max(2000) });

export interface ServiceRequest {
  id: string;
  reference: string;
  customerId: string;
  capabilityId: string;
  channel: string;
  state: RequestState;
  closeReason: CloseReason | null;
  requirements: Requirements;
  assignedTo: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskEvent {
  id: string;
  type: string;
  actorType: string;
  actorId: string;
  payload: SafeMetadata;
  occurredAt: Date;
}

export interface ExecutionApproval {
  id: string;
  scopeHash: string;
  feePaise: number;
}

export interface OperatorNote {
  id: string;
  body: string;
  authorId: string;
  createdAt: Date;
}

/** Binds an approval to exactly what the customer agreed to. Any change invalidates it. */
export const scopeHash = (r: Pick<ServiceRequest, 'capabilityId' | 'requirements'>, feePaise: number): string =>
  hashRequest({ capabilityId: r.capabilityId, requirements: r.requirements, feePaise });

export interface CapabilityRepository {
  list(): Promise<Capability[]>;
  findById(id: string): Promise<Capability | null>;
  findByKey(key: string): Promise<Capability | null>;
}

export interface StatusLink {
  requestId: string;
  expiresAt: Date;
}

export interface RequestRepository {
  insert(
    r: Pick<ServiceRequest, 'reference' | 'customerId' | 'capabilityId' | 'channel' | 'requirements'>,
  ): Promise<ServiceRequest>;
  find(id: string): Promise<ServiceRequest | null>;
  /** Row lock for the rest of the transaction. */
  lock(id: string): Promise<ServiceRequest | null>;
  list(filter: { open: boolean }): Promise<ServiceRequest[]>;
  /** A customer's own requests, newest first. */
  listByCustomer(customerId: string): Promise<ServiceRequest[]>;
  /** Applies a change and increments the version. */
  update(
    id: string,
    change: Partial<Pick<ServiceRequest, 'state' | 'closeReason' | 'requirements' | 'assignedTo'>>,
  ): Promise<ServiceRequest>;
  addEvent(requestId: string, event: Omit<TaskEvent, 'id' | 'occurredAt'>): Promise<void>;
  events(requestId: string): Promise<TaskEvent[]>;
  addApproval(
    requestId: string,
    a: Omit<ExecutionApproval, 'id'> & {
      type?: 'execution' | 'purchase';
      quoteId?: string;
      channel: string;
      evidenceRef: string;
      recordedBy: string;
    },
  ): Promise<{ id: string }>;
  latestApproval(requestId: string): Promise<ExecutionApproval | null>;
  addNote(requestId: string, note: { body: string; authorId: string }): Promise<{ id: string }>;
  notes(requestId: string): Promise<OperatorNote[]>;
  /** Revokes earlier links so one live link exists per request. */
  replaceLink(link: StatusLink & { tokenHash: string; createdBy: string }): Promise<void>;
  findLiveLink(tokenHash: string, now: Date): Promise<StatusLink | null>;
}
