import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { isOutOfCreditsText, tokensToCredits } from '@/lib/ai-credits';
import { canChangeRoles, canModerate, type AdminUser } from '@/lib/admin-api';

const user = (role: AdminUser['role'], id = 'u1'): AdminUser => ({
  id, username: id, email: null, status: 'pending', ban_until: null, created_at: '', role, requested_role: 'user',
});

describe('AI credit charging', () => {
  it('divides tokens by the admin-set tokens per credit', () => {
    expect(tokensToCredits(1500, 1000)).toBe(1.5);
    expect(tokensToCredits(2000, 500)).toBe(4);
  });
  it('charges at least 0.01 credit for any used tokens, and nothing for none', () => {
    expect(tokensToCredits(1, 1000)).toBe(0.01);
    expect(tokensToCredits(0, 1000)).toBe(0);
  });
  it('recognises the server out-of-credits message', () => {
    expect(isOutOfCreditsText('{"error":"Out of AI credits. Buy more in the Store to keep using AI features."}')).toBe(true);
    expect(isOutOfCreditsText('{"error":"Rate limited"}')).toBe(false);
  });
});

describe('moderator permissions', () => {
  const mod = { isAdmin: false, isModerator: true, id: 'me' };
  const admin = { isAdmin: true, isModerator: false, id: 'me' };
  it('moderators can act on regular users only', () => {
    expect(canModerate(mod, user('user'))).toBe(true);
    expect(canModerate(mod, user('moderator'))).toBe(false);
    expect(canModerate(mod, user('admin'))).toBe(false);
  });
  it('only admins can change roles or promote', () => {
    expect(canChangeRoles(mod)).toBe(false);
    expect(canChangeRoles(admin)).toBe(true);
  });
  it('no one moderates their own account', () => {
    expect(canModerate(admin, user('user', 'me'))).toBe(false);
  });
});
