// POST /v1/exit/heartbeat every 15 s (NF-26, EX-10): app version and network type only.
import { api, APP, APP_VERSION } from '../../api.ts';
import { setHeartbeat } from './connection.ts';

function networkType(): string | undefined {
  const c = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
  return c?.effectiveType;
}

setHeartbeat(async (signal) => {
  try {
    const type = networkType();
    await api.POST('/v1/exit/heartbeat', {
      body: {
        sentAt: new Date().toISOString(),
        appVersion: `${APP}@${APP_VERSION}`,
        ...(type === undefined ? {} : { networkType: type }),
      },
      signal,
    });
    // Any answer from the API (even an error status) means Skipa is reachable.
    return true;
  } catch {
    return false;
  }
});
