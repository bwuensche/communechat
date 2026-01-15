// Desktop notification service (F019)

/**
 * Notification permission states
 */
export type NotificationPermission = 'default' | 'granted' | 'denied';

/**
 * Options for showing a notification
 */
export interface NotificationOptions {
  title: string;
  body?: string;
  icon?: string;
  tag?: string;
  onClick?: () => void;
}

/**
 * Desktop notification service
 */
class NotificationService {
  private defaultIcon = '/favicon.ico';

  /**
   * Check if notifications are supported
   */
  isSupported(): boolean {
    return 'Notification' in window;
  }

  /**
   * Get current permission state
   */
  getPermission(): NotificationPermission {
    if (!this.isSupported()) return 'denied';
    return Notification.permission as NotificationPermission;
  }

  /**
   * Request notification permission
   */
  async requestPermission(): Promise<NotificationPermission> {
    if (!this.isSupported()) return 'denied';

    try {
      const result = await Notification.requestPermission();
      return result as NotificationPermission;
    } catch {
      return 'denied';
    }
  }

  /**
   * Show a desktop notification
   */
  show(options: NotificationOptions): Notification | null {
    if (!this.isSupported()) return null;
    if (this.getPermission() !== 'granted') return null;

    try {
      const notification = new Notification(options.title, {
        body: options.body,
        icon: options.icon || this.defaultIcon,
        tag: options.tag,
        silent: true, // We handle sounds separately
      });

      if (options.onClick) {
        notification.onclick = () => {
          window.focus();
          options.onClick?.();
          notification.close();
        };
      }

      // Auto-close after 5 seconds
      setTimeout(() => {
        notification.close();
      }, 5000);

      return notification;
    } catch (error) {
      console.error('Failed to show notification:', error);
      return null;
    }
  }

  /**
   * Show a preview notification for testing
   */
  showPreview(): Notification | null {
    return this.show({
      title: 'Notification Test',
      body: 'This is a preview notification from Commune',
    });
  }
}

export const notificationService = new NotificationService();
