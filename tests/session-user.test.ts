// The signed-in user is read from the verified login token (lib/db/session.ts).
import { describe, expect, it } from 'vitest';
import { userFromClaims } from '@/lib/db/session';

describe('userFromClaims', () => {
  it('reads the id and email', () => {
    expect(userFromClaims({ sub: 'u1', email: 'a@b.lk' })).toEqual({ id: 'u1', email: 'a@b.lk' });
    expect(userFromClaims({ sub: 'u1' })).toEqual({ id: 'u1', email: null });
  });

  it('is null without a user id', () => {
    for (const claims of [null, undefined, {}, { sub: '' }, { sub: 5 }, { email: 'a@b.lk' }]) expect(userFromClaims(claims)).toBeNull();
  });
});
