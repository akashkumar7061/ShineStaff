// Alerts to the admins when something from the customer app needs a decision
// (parity spec G1): a sound and toast in the open admin panel (socket) and a
// browser push. The server wires the real senders at start-up; tests and
// scripts run without them.
//
// Messages carry only the booking ref and time, never customer details, so
// nothing personal reaches a lock screen.

export type AdminAlert = {
  type: 'APP_REQUEST' | 'APP_CUSTOMER_REQUEST' | 'APP_OFFER_ANSWER';
  ref: string;
  message: string;
};

let sender: ((a: AdminAlert) => void | Promise<void>) | null = null;

export const setAdminAlertSender = (fn: typeof sender): void => {
  sender = fn;
};

export const alertAdmins = (a: AdminAlert): void => {
  if (!sender) return;
  Promise.resolve(sender(a)).catch((e) => console.error('[app api] admin alert failed:', (e as Error).message));
};
