/**
 * Job names (ADR-0005). Every delivery job must re-run the delivery-time gate before sending.
 * Only the no-op job is implemented in Milestone 1.
 */
export const JOBS = {
  noop: 'noop',
} as const;

export type NoopPayload = { note: string };

export async function handleNoop(payload: NoopPayload): Promise<{ handled: true; note: string }> {
  return { handled: true, note: payload.note };
}
