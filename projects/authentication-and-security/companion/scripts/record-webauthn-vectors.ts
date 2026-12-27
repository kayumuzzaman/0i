// Records the WebAuthn test vectors in fixtures/webauthn-vectors.json, once.
//
//   node scripts/record-webauthn-vectors.ts
//
// The vectors come from this project's software authenticator (tests/soft-authenticator.ts), not from a
// browser or a hardware authenticator: a real ceremony needs a browser and a user, which a test run does not
// have. They are frozen in the file so that checkpoint 6 verifies fixed bytes, the way a library tests
// against recorded responses. Recording again replaces every value (keys, challenges, signatures).
import { writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { create, get } from '../tests/soft-authenticator.ts';

const rpId = 'id.worksphere.example';
const origin = 'https://id.worksphere.example';
const challenge = () => randomBytes(32).toString('base64url');
const userHandle = randomBytes(32).toString('base64url');

const regChallenge = challenge();
const { credential, response: registration } = create({ origin, rpId, challenge: regChallenge, userHandle });
const auth1 = challenge();
const auth2 = challenge();
const vectors = {
  note: 'Recorded from the software authenticator in tests/soft-authenticator.ts, not from a browser. Fictional; no real account.',
  recorded: new Date().toISOString().slice(0, 10),
  rpId, origin,
  registration: { challenge: regChallenge, response: registration },
  authentication: [
    { challenge: auth1, response: get(credential, { origin, rpId, challenge: auth1, counter: 0 }) },
    { challenge: auth2, response: get(credential, { origin, rpId, challenge: auth2, counter: 0 }) },
  ],
  tampered: {
    registrationLookalikeOrigin: (() => { const c = challenge(); return { challenge: c, response: create({ origin: 'https://worksphere-signin.example', rpId, challenge: c, userHandle }).response }; })(),
    registrationOtherRpId: (() => { const c = challenge(); return { challenge: c, response: create({ origin, rpId: 'worksphere-signin.example', challenge: c, userHandle }).response }; })(),
    registrationNoUserVerification: (() => { const c = challenge(); return { challenge: c, response: create({ origin, rpId, challenge: c, userHandle, flags: 0x59 }).response }; })(),
    registrationGetType: (() => { const c = challenge(); return { challenge: c, response: create({ origin, rpId, challenge: c, userHandle, type: 'webauthn.get' }).response }; })(),
    authenticationLookalikeOrigin: (() => { const c = challenge(); return { challenge: c, response: get(credential, { origin: 'https://worksphere-signin.example', rpId, challenge: c, counter: 0 }) }; })(),
    authenticationNoUserVerification: (() => { const c = challenge(); return { challenge: c, response: get(credential, { origin, rpId, challenge: c, flags: 0x19, counter: 0 }) }; })(),
  },
  deviceBound: (() => {
    // A security-key-style credential (BE and BS clear) that keeps a counter: 5, then 6, then a replayed 5.
    const c0 = challenge();
    const made = create({ origin, rpId, challenge: c0, userHandle, flags: 0x45, counter: 4 });
    const c1 = challenge(); const c2 = challenge(); const c3 = challenge();
    return {
      registration: { challenge: c0, response: made.response },
      authentication: [
        { challenge: c1, response: get(made.credential, { origin, rpId, challenge: c1, counter: 5 }) },
        { challenge: c2, response: get(made.credential, { origin, rpId, challenge: c2, counter: 6 }) },
        { challenge: c3, response: get(made.credential, { origin, rpId, challenge: c3, counter: 5 }) },
      ],
    };
  })(),
};
writeFileSync(new URL('../fixtures/webauthn-vectors.json', import.meta.url), `${JSON.stringify(vectors, null, 2)}\n`);
console.log('wrote fixtures/webauthn-vectors.json');
