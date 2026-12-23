import { z } from 'zod';

/** Queue that carries one check of one watch. */
export const WATCH_CHECK_QUEUE = 'watch-check';

export const watchCheckPayloadSchema = z.strictObject({ watchId: z.uuid() });

export type WatchCheckPayload = z.infer<typeof watchCheckPayloadSchema>;

/** Queue that emails one watch's unsent alerts (the outbox), one job per watch. */
export const SEND_ALERTS_QUEUE = 'send-alerts';

export const sendAlertsPayloadSchema = z.strictObject({ watchId: z.uuid() });

export type SendAlertsPayload = z.infer<typeof sendAlertsPayloadSchema>;

/** Queue whose one repeating job queues a check for every watch that is due. */
export const SCHEDULE_CHECKS_QUEUE = 'schedule-checks';

export const scheduleChecksPayloadSchema = z.strictObject({});

export type ScheduleChecksPayload = z.infer<typeof scheduleChecksPayloadSchema>;

/** Queue that emails one sign-in link. The token never enters Redis. */
export const SEND_SIGN_IN_LINK_QUEUE = 'send-sign-in-link';

export const sendSignInLinkPayloadSchema = z.strictObject({ signInTokenId: z.uuid() });

export type SendSignInLinkPayload = z.infer<typeof sendSignInLinkPayloadSchema>;
