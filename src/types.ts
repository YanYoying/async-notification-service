export const channels = ['email', 'sms', 'push'] as const;
export type NotificationChannel = typeof channels[number];

export interface NotificationMessage {
  id: string;
  eventType: string;
  channel: NotificationChannel;
  recipient: string;
  subject?: string;
  body: string;
  attempt: number;
  createdAt: string;
}
