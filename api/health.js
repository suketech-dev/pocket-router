import { setApiHeaders } from './_lib/auth.js';
import { getStorageMode } from './_lib/store.js';
import { APP_BUILD, APP_VERSION } from './_lib/version.js';

export default function handler(req, res) {
  setApiHeaders(res);
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  return res.status(200).json({
    ok: true,
    service: 'pocket-router-api',
    version: APP_VERSION,
    build: APP_BUILD,
    storage: getStorageMode(),
    webhookConfigured: Boolean(process.env.ALERT_WEBHOOK_URL),
    serverTime: Date.now()
  });
}
