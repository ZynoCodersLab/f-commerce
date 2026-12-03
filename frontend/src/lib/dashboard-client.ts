import {
  DashboardErrorCode,
  DashboardSchema,
  type DashboardDto,
  type DashboardRange,
} from '@f-commerce/contracts';
import { apiFetch, isTimeoutError } from './auth-client';

export class DashboardApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'DashboardApiError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function fetchDashboard(range: DashboardRange): Promise<DashboardDto> {
  let response: Response;
  try {
    response = await apiFetch(`/api/dashboard?range=${encodeURIComponent(range)}`);
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new DashboardApiError(
        'Dashboard request timed out. Please try again.',
        503,
        DashboardErrorCode.DASHBOARD_TIMEOUT,
      );
    }
    throw new DashboardApiError('Could not reach the server. Please try again.', 0);
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const record = isRecord(payload) ? payload : {};
    const code = typeof record.error === 'string' ? record.error : undefined;
    const message =
      typeof record.message === 'string'
        ? record.message
        : code === DashboardErrorCode.DASHBOARD_TIMEOUT
          ? 'Dashboard took too long to load. Please try again.'
          : 'Could not load dashboard metrics.';

    throw new DashboardApiError(message, response.status, code);
  }

  const rawData = isRecord(payload) && 'data' in payload ? payload.data : payload;
  const parsed = DashboardSchema.safeParse(rawData);
  if (!parsed.success) {
    throw new DashboardApiError('Received an unexpected dashboard response.', response.status);
  }

  return parsed.data;
}
