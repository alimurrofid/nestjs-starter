import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request } from 'express';

/**
 * Request-scoped context for code that does not receive the HTTP request
 * directly (for example AuditService). The middleware runs every request inside
 * this storage so audit logs can include request_id, IP, and user agent.
 */
export const requestContext: AsyncLocalStorage<Request> =
  new AsyncLocalStorage();
