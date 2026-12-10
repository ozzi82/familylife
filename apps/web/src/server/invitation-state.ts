/** Result of creating an invitation; the code is shown once and never stored in clear. */
export type InvitationState = { code: string | null; error: string | null };
