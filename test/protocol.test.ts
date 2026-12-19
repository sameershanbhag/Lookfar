import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeRequest, isPingResult, parseLine } from '../src/shared/protocol';

const fixtureDir = join(__dirname, 'fixtures', 'protocol');
const fixtures = readdirSync(fixtureDir)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, ...JSON.parse(readFileSync(join(fixtureDir, name), 'utf8')) }));

describe('helper protocol (TypeScript side)', () => {
  it.each(fixtures)('encodes the request in $name as one JSON line', ({ request }) => {
    const line = encodeRequest(request.id, request.cmd, request.args);
    expect(line.endsWith('\n')).toBe(true);
    expect(line.slice(0, -1)).not.toContain('\n');
    expect(JSON.parse(line)).toEqual(request);
  });

  it.each(fixtures)('parses the response in $name', ({ response }) => {
    const parsed = parseLine(JSON.stringify(response));
    expect(parsed).toEqual({ kind: 'response', message: response });
  });

  it('recognises a ping result', () => {
    const ping = fixtures.find((f) => f.name === 'ping.json');
    expect(isPingResult(ping?.response.result)).toBe(true);
    expect(isPingResult({ pong: false })).toBe(false);
  });

  it('parses events and rejects junk', () => {
    expect(parseLine('{"event":"displaysChanged"}')).toEqual({
      kind: 'event',
      message: { event: 'displaysChanged', data: undefined },
    });
    expect(parseLine('not json').kind).toBe('invalid');
    expect(parseLine('{"id":1}').kind).toBe('invalid');
  });
});
