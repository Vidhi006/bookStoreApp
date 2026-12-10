import { notificationEndpoints } from '@/config/apiEndpoints';
import { apiRequest } from '@/services/http';
import type { ApiResult } from '@/services/http';
import type { WishlistNotification } from '@/types';

export interface NotificationListResponse {
  notifications?: WishlistNotification[];
  error?: string;
}

export interface NotificationActionResponse {
  success?: boolean;
  isRead?: boolean;
  emailStatus?: WishlistNotification['emailStatus'];
  status?: 'sent' | 'failed' | 'sending' | 'uncertain' | 'already-sent';
  emailError?: string;
  error?: string;
}

export const notificationService = {
  //Ye function backend ke notifications API ko request bhejta h
  getNotifications: (signal?: AbortSignal): Promise<ApiResult<NotificationListResponse>> =>
    apiRequest<NotificationListResponse>(notificationEndpoints.list, { signal }),
  markRead: (notificationId: string): Promise<ApiResult<NotificationActionResponse>> =>
    apiRequest<NotificationActionResponse>(notificationEndpoints.list, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationId }),
    }),
  retryEmail: (notificationId: string): Promise<ApiResult<NotificationActionResponse>> =>
    apiRequest<NotificationActionResponse>(notificationEndpoints.list, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notificationId }),
    }),
};
