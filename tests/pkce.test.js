import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createCodeChallenge, createRandomString } from '../src/spotify/pkce.js';

describe('PKCE', () => {
  it('derives the S256 challenge from RFC 7636, appendix B', async () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    assert.equal(await createCodeChallenge(verifier), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('creates verifiers of the requested length from the unreserved charset', () => {
    const verifier = createRandomString(64);
    assert.equal(verifier.length, 64);
    assert.match(verifier, /^[A-Za-z0-9\-._~]+$/);
  });

  it('does not repeat itself', () => {
    assert.notEqual(createRandomString(), createRandomString());
  });
});
