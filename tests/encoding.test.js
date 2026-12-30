import { describe, expect, it } from 'vitest';
import { decodeUtf8 } from '../src/encoding.js';

describe('UTF-8 decoding', () => {
  it('decodes valid UTF-8 including non-ASCII names', () => {
    const bytes = new TextEncoder().encode('1 NAME Zoë /Smörgås/');
    expect(decodeUtf8(bytes)).toBe('1 NAME Zoë /Smörgås/');
  });

  it('rejects malformed bytes instead of replacing them', () => {
    expect(() => decodeUtf8(Uint8Array.from([0x66, 0xff, 0x6f]))).toThrow(/not valid UTF-8/);
  });
});
