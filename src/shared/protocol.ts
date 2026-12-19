// Messages between the Electron main process and the Swift helper (lookfar-helper).
// One JSON object per line. Requests go to the helper's stdin; responses and events come
// back on its stdout. The Swift side lives in native/LookfarHelper/Sources/LookfarCore/Protocol.swift
// and both sides are tested against the files in test/fixtures/protocol/.

export type Command = 'ping';

export interface Request {
  id: number;
  cmd: Command | string;
  args: Record<string, unknown>;
}

export interface OkResponse {
  id: number;
  ok: true;
  result: unknown;
}

export interface ErrorResponse {
  id: number;
  ok: false;
  error: string;
}

export type Response = OkResponse | ErrorResponse;

export interface HelperEvent {
  event: string;
  data?: unknown;
}

export interface PingResult {
  pong: true;
  version: string;
}

export type Incoming =
  | { kind: 'response'; message: Response }
  | { kind: 'event'; message: HelperEvent }
  | { kind: 'invalid'; line: string; reason: string };

export function encodeRequest(
  id: number,
  cmd: Command | string,
  args: Record<string, unknown> = {},
): string {
  const request: Request = { id, cmd, args };
  return JSON.stringify(request) + '\n';
}

export function parseLine(line: string): Incoming {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return { kind: 'invalid', line, reason: 'not JSON' };
  }
  if (typeof value !== 'object' || value === null) {
    return { kind: 'invalid', line, reason: 'not an object' };
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj.event === 'string') {
    return { kind: 'event', message: { event: obj.event, data: obj.data } };
  }
  if (typeof obj.id !== 'number' || typeof obj.ok !== 'boolean') {
    return { kind: 'invalid', line, reason: 'missing id or ok' };
  }
  if (obj.ok) {
    return { kind: 'response', message: { id: obj.id, ok: true, result: obj.result } };
  }
  return {
    kind: 'response',
    message: {
      id: obj.id,
      ok: false,
      error: typeof obj.error === 'string' ? obj.error : 'unknown error',
    },
  };
}

export function isPingResult(value: unknown): value is PingResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as PingResult).pong === true &&
    typeof (value as PingResult).version === 'string'
  );
}
