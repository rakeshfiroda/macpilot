import { signedRequestMessage } from './signedRequest';
import { toBase64Url } from '@macpilot/protocol';

export interface ApiErrorBody {
  code: string;
  message: string;
  requestId: string;
  retryable: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
  get code() {
    return this.body.code;
  }
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  accessToken?: string | null;
  /** Sign the request with the controller key (required for realtime tokens). */
  signWith?: CryptoKey;
}

export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const method = opts.method ?? (opts.body === undefined ? 'GET' : 'POST');
  const body = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const headers: Record<string, string> = {};
  if (body) headers['content-type'] = 'application/json';
  if (opts.accessToken) headers.authorization = `Bearer ${opts.accessToken}`;
  if (opts.signWith) {
    const ts = Date.now();
    const msg = await signedRequestMessage(method, path, ts, body);
    const sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      opts.signWith,
      new TextEncoder().encode(msg),
    );
    headers['x-macpilot-timestamp'] = String(ts);
    headers['x-macpilot-signature'] = toBase64Url(new Uint8Array(sig));
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: method === 'GET' ? undefined : body,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, {
      code: 'NETWORK',
      message: 'No connection. Check your internet and try again.',
      requestId: '',
      retryable: true,
    });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      json?.error ?? {
        code: 'HTTP_' + res.status,
        message: 'Something went wrong.',
        requestId: '',
        retryable: res.status >= 500,
      },
    );
  }
  return json as T;
}
