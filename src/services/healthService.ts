import { getDatabaseStatus } from '../lib/database';
import type { HealthResponse } from '../types/features/Health';

export function getHealth(): HealthResponse {
  const database = getDatabaseStatus();
  const revision = process.env.RAILWAY_GIT_COMMIT_SHA;

  return {
    status: database === 'disconnected' ? 'degraded' : 'ok',
    service: 'cpeg-michel-lauret-backend',
    database,
    timestamp: new Date().toISOString(),
    ...(revision && /^[a-f0-9]{40,64}$/i.test(revision) ? { revision } : {}),
  };
}
