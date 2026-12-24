import { setApiHeaders } from './_lib/auth.js';
import { getStorageMode } from './_lib/store.js';

export default function handler(req, res) {
  setApiHeaders(res);
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  return res.status(200).json({
    ok: true,
    service: 'pocket-router-api',
    version: 'v4.6.0',
    build: '2026.12.24.10',
    storage: getStorageMode(),
    webhookConfigured: Boolean(process.env.ALERT_WEBHOOK_URL),
    serverTime: Date.now()
  });
}
