import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** Must match OUT_OF_CREDITS_MESSAGE in supabase/functions/_shared/ai-pool.ts. */
export const OUT_OF_CREDITS_TEXT = 'Out of AI credits';
export const OUT_OF_CREDITS_EVENT = 'ai:out-of-credits';
export const CREDITS_CHANGED_EVENT = 'ai:credits-changed';

export interface AICreditWallet {
  balance: number;
  lifetime_granted: number;
  lifetime_purchased: number;
  lifetime_used: number;
  tokens_per_credit: number;
  credits_enabled: boolean;
  /** Admins, or everyone while credit limits are switched off. */
  unlimited: boolean;
}

/** Same rule as public.ai_tokens_to_credits: round up to 0.01, at least 0.01 for any non-zero call. */
export function tokensToCredits(tokens: number, tokensPerCredit: number): number {
  if (!tokens || tokens <= 0) return 0;
  const tpc = Math.max(Math.floor(tokensPerCredit || 1000), 1);
  return Math.max(Math.ceil((tokens * 100) / tpc) / 100, 0.01);
}

export function isOutOfCreditsText(text: string | null | undefined): boolean {
  return !!text && text.includes(OUT_OF_CREDITS_TEXT);
}

export function formatCredits(n: number | null | undefined): string {
  const v = Number(n) || 0;
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export async function fetchMyCredits(): Promise<AICreditWallet> {
  const { data, error } = await (supabase as any).rpc('get_my_ai_credits');
  if (error) throw error;
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    balance: Number(d.balance) || 0,
    lifetime_granted: Number(d.lifetime_granted) || 0,
    lifetime_purchased: Number(d.lifetime_purchased) || 0,
    lifetime_used: Number(d.lifetime_used) || 0,
    tokens_per_credit: Number(d.tokens_per_credit) || 1000,
    credits_enabled: d.credits_enabled !== false,
    unlimited: d.unlimited === true,
  };
}

/** Signed-in user's AI credits wallet; refreshes after every AI request. */
export function useAICredits(userId: string | null | undefined) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['ai-credits', userId],
    queryFn: fetchMyCredits,
    enabled: !!userId,
    staleTime: 30_000,
  });
  useEffect(() => {
    const onChange = () => qc.invalidateQueries({ queryKey: ['ai-credits'] });
    window.addEventListener(CREDITS_CHANGED_EVENT, onChange);
    window.addEventListener(OUT_OF_CREDITS_EVENT, onChange);
    return () => {
      window.removeEventListener(CREDITS_CHANGED_EVENT, onChange);
      window.removeEventListener(OUT_OF_CREDITS_EVENT, onChange);
    };
  }, [qc]);
  return query;
}

const NOT_AI_FUNCTIONS = ['compiler-proxy', 'ai-key-admin', 'daily-judge'];

/**
 * Watches calls to the app's AI functions: an "Out of AI credits" reply opens the
 * out-of-credits dialog, and any finished AI call refreshes the wallet. Installed
 * once from main.tsx before the app (and its backend client) loads.
 */
export function installAICreditsWatcher() {
  if (typeof window === 'undefined' || (window as any).__aiCreditsWatcher) return;
  (window as any).__aiCreditsWatcher = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await original(input, init);
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const m = url.match(/\/functions\/v1\/([^/?#]+)/);
      if (m && !NOT_AI_FUNCTIONS.includes(m[1])) {
        if (!res.ok) {
          res.clone().text().then((t) => {
            if (isOutOfCreditsText(t)) window.dispatchEvent(new CustomEvent(OUT_OF_CREDITS_EVENT));
          }).catch(() => {});
        } else {
          // Give the server a moment to record the charge before refreshing.
          setTimeout(() => window.dispatchEvent(new CustomEvent(CREDITS_CHANGED_EVENT)), 1500);
        }
      }
    } catch {
      /* never break a request */
    }
    return res;
  };
}

export async function adminAdjustAICredits(userId: string, amount: number, reason: string) {
  const { error } = await (supabase as any).rpc('admin_adjust_ai_credits', {
    _target_user: userId,
    _amount: amount,
    _reason: reason,
  });
  if (error) throw error;
}

export interface AICreditSettings {
  tokens_per_credit: number;
  signup_credits: number;
  credits_enabled: boolean;
  updated_at: string | null;
}

export async function adminGetCreditSettings(): Promise<AICreditSettings> {
  const { data, error } = await (supabase as any).rpc('admin_get_ai_credit_settings');
  if (error) throw error;
  return {
    tokens_per_credit: Number(data?.tokens_per_credit) || 1000,
    signup_credits: Number(data?.signup_credits) || 0,
    credits_enabled: data?.credits_enabled !== false,
    updated_at: data?.updated_at ?? null,
  };
}

export async function adminUpdateCreditSettings(s: Omit<AICreditSettings, 'updated_at'>) {
  const { error } = await (supabase as any).rpc('admin_update_ai_credit_settings', {
    _tokens_per_credit: Math.round(s.tokens_per_credit),
    _signup_credits: s.signup_credits,
    _credits_enabled: s.credits_enabled,
  });
  if (error) throw error;
}
