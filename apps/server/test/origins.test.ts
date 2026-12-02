import { describe, expect, it } from 'vitest';
import { originAllowed, parseOrigins } from '../src/origins.ts';

const allowed = parseOrigins('http://localhost:3000, http://127.0.0.1:3000,http://*.localhost:3000,https://gts.example.com/');

describe('originAllowed', () => {
  it.each([
    ['http://localhost:3000', true],
    ['http://p3.localhost:3000', true],
    ['http://127.0.0.1:3000', true],
    ['https://gts.example.com', true],
    ['http://gts.example.com', false],
    ['http://localhost:4000', false],
    ['http://a.b.localhost:3000', false],
    ['http://p3.localhost.evil.com:3000', false],
    ['http://evil-localhost:3000', false],
    ['https://evil.com', false],
    ['null', false],
    ['', false],
  ])('%s → %s', (origin, expected) => {
    expect(originAllowed(origin, allowed)).toBe(expected);
  });
});
