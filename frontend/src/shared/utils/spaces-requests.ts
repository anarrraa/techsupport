import type { SpaceDraft, SpaceId, SpaceInput } from '@backend/spaces/spaces.ts';
import { withLogin } from './report-requests.ts';

export class SpaceRequestError extends Error {
  readonly status: number;
  constructor(status: number, message = 'Space request failed') { super(message); this.status = status; }
}

const apiFetch: typeof fetch = (input, init) => withLogin(fetch)(input, init);

async function responseBody(response: Response): Promise<unknown> {
  if (response.ok) return response.json();
  // Only the input validator's bounded, value-free message may be displayed. Never echo a server fault.
  let reason: string | undefined;
  if (response.status === 400) {
    const body = await response.json().catch(() => null) as { error?: unknown } | null;
    if (typeof body?.error === 'string' && body.error.length <= 300) reason = body.error;
  }
  throw new SpaceRequestError(response.status, reason);
}

export async function fetchSpaces(fetcher: typeof fetch = apiFetch): Promise<SpaceDraft[]> {
  const body = await responseBody(await fetcher('/api/spaces', { signal: AbortSignal.timeout(15_000), cache: 'no-store' })) as { spaces: SpaceDraft[] };
  return body.spaces;
}

export async function saveSpace(id: SpaceId, input: SpaceInput, fetcher: typeof fetch = apiFetch): Promise<SpaceDraft> {
  return await responseBody(await fetcher(`/api/spaces/${encodeURIComponent(id)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(15_000),
  })) as SpaceDraft;
}
