export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_REQUEST'
  | 'RATE_LIMITED'
  | 'CODE_INVALID'
  | 'CODE_EXPIRED'
  | 'ENROLLMENT_PENDING'
  | 'PAIRING_NOT_CLAIMED'
  | 'DEVICE_REVOKED'
  | 'CONTROLLER_REVOKED'
  | 'NOT_PAIRED'
  | 'BAD_SIGNATURE'
  | 'STALE_REQUEST'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_REQUEST: 400,
  RATE_LIMITED: 429,
  CODE_INVALID: 400,
  CODE_EXPIRED: 410,
  ENROLLMENT_PENDING: 409,
  PAIRING_NOT_CLAIMED: 409,
  DEVICE_REVOKED: 403,
  CONTROLLER_REVOKED: 403,
  NOT_PAIRED: 403,
  BAD_SIGNATURE: 401,
  STALE_REQUEST: 401,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}
