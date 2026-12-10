import webpush from 'web-push';
import User from '../models/User';

// The VAPID key pair signs the browser push messages. It comes only from the
// server's environment (Render): the private key must never be in the code,
// or anyone could send notifications in ShineStaff's name. Without it, push
// is off and the rest of the server works as before.
// New pair: `npx web-push generate-vapid-keys`.
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const pushEnabled = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);

if (pushEnabled) {
  webpush.setVapidDetails('mailto:support@shinestaff.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
} else if (process.env.NODE_ENV !== 'test') {
  console.warn('[push] VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY not set: browser notifications are off.');
}

/** The public key browsers subscribe with; null while push is off. */
export const vapidPublicKey = (): string | null => (pushEnabled ? VAPID_PUBLIC_KEY : null);

export const sendPushNotification = async (
  userId: string,
  title: string,
  body: string,
  url: string = '/'
) => {
  if (!pushEnabled) return;
  try {
    const user = await User.findById(userId);
    if (!user || !user.pushSubscriptions || user.pushSubscriptions.length === 0) {
      return;
    }

    const payload = JSON.stringify({ title, body, url });
    const failedSubscriptions: string[] = [];

    await Promise.all(
      user.pushSubscriptions.map(async (subscription: any) => {
        try {
          await webpush.sendNotification(subscription, payload);
        } catch (error: any) {
          // If subscription is expired or inactive (404 or 410), flag it for removal
          if (error.statusCode === 410 || error.statusCode === 404) {
            failedSubscriptions.push(subscription.endpoint);
          } else {
            console.error('Failed to send push notification to subscription endpoint:', subscription.endpoint, error.message);
          }
        }
      })
    );

    // Clean up failed subscriptions from database
    if (failedSubscriptions.length > 0) {
      await User.findByIdAndUpdate(userId, {
        $pull: {
          pushSubscriptions: {
            endpoint: { $in: failedSubscriptions }
          }
        }
      });
    }
  } catch (err: any) {
    console.error('Push notification trigger error:', err.message);
  }
};

export const sendPushToAdmins = async (title: string, body: string, url: string = '/') => {
  try {
    const admins = await User.find({ role: 'admin' });
    await Promise.all(
      admins.map((admin) => sendPushNotification(admin._id.toString(), title, body, url))
    );
  } catch (err: any) {
    console.error('Failed to send push to admins:', err.message);
  }
};
