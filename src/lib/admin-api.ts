import { supabase } from '@/integrations/supabase/client';

export type StaffRole = 'admin' | 'moderator' | 'user';

export interface AdminUser {
  id: string;
  username: string;
  email: string | null;
  status: string;
  ban_until: string | null;
  created_at: string;
  role: StaffRole;
  requested_role: string;
}

/** Profiles joined with their role; soft-deleted rows are hidden. */
export async function fetchAdminUsers(): Promise<AdminUser[]> {
  const [{ data: profiles, error }, { data: roles }] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, username, status, ban_until, created_at, email, requested_role')
      .order('created_at', { ascending: false }),
    supabase.from('user_roles').select('user_id, role'),
  ]);
  if (error) throw error;
  const rank: Record<string, number> = { admin: 3, moderator: 2, user: 1 };
  const roleMap = new Map<string, StaffRole>();
  for (const r of roles ?? []) {
    const cur = roleMap.get(r.user_id);
    if (!cur || rank[r.role] > rank[cur]) roleMap.set(r.user_id, r.role as StaffRole);
  }
  return (profiles ?? [])
    .map((p: any) => ({
      ...p,
      status: p.status || 'pending',
      role: roleMap.get(p.id) ?? 'user',
      requested_role: p.requested_role || 'user',
    }))
    .filter((u) => u.status !== 'deleted');
}

/**
 * Whether the signed-in staff member may act on this user.
 * Moderators manage regular users only; admins manage everyone except themselves for destructive actions.
 */
export function canModerate(actor: { isAdmin: boolean; isModerator: boolean; id?: string }, target: AdminUser): boolean {
  if (actor.id && actor.id === target.id) return false;
  if (actor.isAdmin) return true;
  if (actor.isModerator) return target.role === 'user';
  return false;
}

/** Only admins may change roles or promote anyone. */
export function canChangeRoles(actor: { isAdmin: boolean }): boolean {
  return actor.isAdmin;
}

export function isRestricted(status: string) {
  return status === 'blocked' || status === 'temporarily_banned';
}

export async function setUserStatus(userId: string, status: string, banUntil: string | null = null) {
  const { error, count } = await supabase
    .from('profiles')
    .update({ status, ban_until: banUntil }, { count: 'exact' })
    .eq('id', userId);
  if (error) throw error;
  if (count === 0) throw new Error('You do not have permission to change this account.');
}

export async function setUserRole(userId: string, role: StaffRole) {
  const { error } = await supabase.rpc('admin_update_user_role', { target_user_id: userId, new_role: role as any });
  if (error) throw error;
}

// ── AI admin service (admin only) ────────────────────────────────────────────
export async function callAIAdmin<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Not signed in');
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-key-admin`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = {};
  try { json = text ? JSON.parse(text) : {}; } catch { throw new Error(`Unexpected server reply (HTTP ${res.status})`); }
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

export interface UsageAgg {
  key: string;
  requests: number;
  ok: number;
  rate_limited: number;
  out_of_credits: number;
  errors: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  credits_used: number;
  avg_latency_ms: number | null;
  features: Record<string, number>;
  last_at: string;
  user_id?: string | null;
  username?: string;
  email?: string | null;
  balance?: number | null;
}

export interface UsageLog {
  id: string;
  created_at: string;
  user_id: string | null;
  username: string;
  feature: string;
  provider: string;
  model: string;
  key_label: string | null;
  status: string;
  http_status: number | null;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  credits_used: number;
  latency_ms: number | null;
  error: string | null;
}

export interface UsageAnalytics {
  days: number;
  totals: {
    requests: number; ok: number; prompt_tokens: number; completion_tokens: number; total_tokens: number;
    credits_used: number; rate_limited: number; out_of_credits: number; errors: number; users: number;
    avg_latency_ms: number | null; p95_latency_ms: number | null;
  };
  daily: { date: string; requests: number; tokens: number; credits: number; errors: number; users: number }[];
  creditsIn: { purchased: number; granted: number };
  creditSettings: { tokens_per_credit: number; signup_credits: number; credits_enabled: boolean } | null;
  byUser: UsageAgg[];
  byFeature: UsageAgg[];
  byModel: UsageAgg[];
  recent: UsageLog[];
}

export function fetchUsageAnalytics(days: number) {
  return callAIAdmin<UsageAnalytics>({ action: 'usage_analytics', days });
}

/** Human names for AI feature keys recorded in usage logs. */
export const FEATURE_LABELS: Record<string, string> = {
  'ide-chatbot': 'Home IDE chat',
  'feature-chat': 'In-page AI chat',
  complexity: 'Complexity analysis',
  'code-review': 'Code review',
  'debug-trace': 'Debug trace',
  'adaptive-path': 'Adaptive path',
  'problem-generation': 'Problem generation',
  'agent-solver': 'Agent solver',
  'agent-generate-tests': 'Agent test generation',
  'agent-system-patch': 'Agent system patch',
};

export function featureLabel(key: string) {
  return FEATURE_LABELS[key] ?? key.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}
