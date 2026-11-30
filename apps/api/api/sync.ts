import type { IncomingMessage, ServerResponse } from 'node:http';
import { initDatabase } from '../src/infrastructure/database/client.js';
import {
  handleGetSyncStatus,
  handleSyncAll,
  handleSyncCrude,
  handleSyncElectric,
  handleSyncGas,
  handleSyncHydrogen,
} from '../src/presentation/controllers/syncController.js';
import { getRequestHeader, getRequestUrl, writeWebResponse } from '../src/presentation/http/vercel.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = getRequestUrl(req);
  const target = url.searchParams.get('target') || 'all';
  const isStatusRequest = url.pathname.endsWith('/status');

  // Sync requests must be authenticated in Vercel. Status remains public for diagnostics.
  const cronSecret = process.env.CRON_SECRET;
  if (!isStatusRequest && process.env.VERCEL && !cronSecret) {
    await writeWebResponse(res, new Response(JSON.stringify({ error: 'CRON_SECRET is not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }));
    return;
  }
  if (!isStatusRequest && cronSecret) {
    const authHeader = getRequestHeader(req, 'authorization');
    if (authHeader !== `Bearer ${cronSecret}`) {
      await writeWebResponse(res, new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }));
      return;
    }
  }

  await initDatabase();

  let response: Response;
  if (url.pathname.endsWith('/status')) {
    response = await handleGetSyncStatus();
  } else {
    switch (target) {
      case 'gas':
        response = await handleSyncGas();
        break;
      case 'electric':
        response = await handleSyncElectric();
        break;
      case 'hydrogen':
        response = await handleSyncHydrogen();
        break;
      case 'crude':
        response = await handleSyncCrude();
        break;
      case 'all':
      default:
        response = await handleSyncAll();
        break;
    }
  }

  await writeWebResponse(res, response);
}
