import { GedcomError } from './gedcom.js';

/** Decode bytes without silently replacing malformed UTF-8 sequences. */
export function decodeUtf8(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch (error) {
    throw new GedcomError(
      'The file is not valid UTF-8. Please export it as GEDCOM 5.5.1 with UTF-8 encoding.',
      error,
    );
  }
}
