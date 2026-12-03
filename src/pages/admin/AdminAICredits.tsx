import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Save, Search, Plus, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { fetchAdminUsers, type AdminUser } from '@/lib/admin-api';
import {
  adminAdjustAICredits, adminGetCreditSettings, adminUpdateCreditSettings, formatCredits, tokensToCredits,
} from '@/lib/ai-credits';
import { PageHeader, StatCard } from './AdminLayout';
import AICreditEarningRules from '@/components/admin/AICreditEarningRules';

interface WalletRow { user_id: string; balance: number; lifetime_used: number; lifetime_purchased: number; lifetime_granted: number }
interface TxRow { id: string; user_id: string; amount: number; kind: string; reason: string | null; created_at: string }

async function fetchWallets(): Promise<WalletRow[]> {
  const { data, error } = await (supabase as any).from('user_ai_credits').select('user_id,balance,lifetime_used,lifetime_purchased,lifetime_granted');
  if (error) throw error;
  return (data ?? []).map((w: any) => ({
    user_id: w.user_id,
    balance: Number(w.balance) || 0,
    lifetime_used: Number(w.lifetime_used) || 0,
    lifetime_purchased: Number(w.lifetime_purchased) || 0,
    lifetime_granted: Number(w.lifetime_granted) || 0,
  }));
}

async function fetchCreditTx(): Promise<TxRow[]> {
  const { data, error } = await (supabase as any).from('ai_credit_transactions').select('id,user_id,amount,kind,reason,created_at').order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return data ?? [];
}

const KIND_LABEL: Record<string, string> = { signup: 'Starting credits', purchase: 'Store purchase', admin: 'Admin adjustment', reward: 'Earned reward' };

export default function AdminAICredits() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const { data: settings, isLoading: settingsLoading } = useQuery({ queryKey: ['ai-credit-settings'], queryFn: adminGetCreditSettings });
  const { data: users = [] } = useQuery({ queryKey: ['admin-users'], queryFn: fetchAdminUsers });
  const { data: wallets = [], isLoading: walletsLoading } = useQuery({ queryKey: ['admin-ai-wallets'], queryFn: fetchWallets });
  const { data: txs = [] } = useQuery({ queryKey: ['admin-ai-credit-tx'], queryFn: fetchCreditTx });

  const [form, setForm] = useState({ tokens_per_credit: '1000', signup_credits: '50', credits_enabled: true });
  useEffect(() => {
    if (settings) setForm({ tokens_per_credit: String(settings.tokens_per_credit), signup_credits: String(settings.signup_credits), credits_enabled: settings.credits_enabled });
  }, [settings]);

  const [adjust, setAdjust] = useState<{ user: AdminUser; amount: string; reason: string } | null>(null);

  const saveSettings = useMutation({
    mutationFn: () => adminUpdateCreditSettings({
      tokens_per_credit: Number(form.tokens_per_credit),
      signup_credits: Number(form.signup_credits),
      credits_enabled: form.credits_enabled,
    }),
    onSuccess: () => { toast.success('Credit settings saved'); qc.invalidateQueries({ queryKey: ['ai-credit-settings'] }); qc.invalidateQueries({ queryKey: ['ai-credits'] }); },
    onError: (e: any) => toast.error(e?.message ?? 'Could not save'),
  });

  const adjustMutation = useMutation({
    mutationFn: (v: { userId: string; amount: number; reason: string }) => adminAdjustAICredits(v.userId, v.amount, v.reason),
    onSuccess: (_d, v) => {
      toast.success(`${v.amount > 0 ? 'Added' : 'Removed'} ${formatCredits(Math.abs(v.amount))} credits`);
      setAdjust(null);
      qc.invalidateQueries({ queryKey: ['admin-ai-wallets'] });
      qc.invalidateQueries({ queryKey: ['admin-ai-credit-tx'] });
      qc.invalidateQueries({ queryKey: ['ai-credits'] });
    },
    onError: (e: any) => toast.error(e?.message ?? 'Could not adjust credits'),
  });

  const walletMap = useMemo(() => new Map(wallets.map((w) => [w.user_id, w])), [wallets]);
  const nameMap = useMemo(() => new Map(users.map((u) => [u.id, u.username])), [users]);
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return users
      .filter((u) => !term || u.username.toLowerCase().includes(term) || (u.email ?? '').toLowerCase().includes(term))
      .map((u) => ({ user: u, wallet: walletMap.get(u.id) }))
      .sort((a, b) => (b.wallet?.lifetime_used ?? 0) - (a.wallet?.lifetime_used ?? 0));
  }, [users, walletMap, q]);

  const tpcPreview = Number(form.tokens_per_credit) || 0;
  const totals = wallets.reduce((t, w) => ({ balance: t.balance + w.balance, used: t.used + w.lifetime_used, bought: t.bought + w.lifetime_purchased }), { balance: 0, used: 0, bought: 0 });
  const empty = rows.filter((r) => r.user.role !== 'admin' && r.wallet && r.wallet.balance <= 0).length;

  return (
    <div className="space-y-8">
      <PageHeader title="AI credits" description="Every AI request by a user spends credits. Admins are never charged." />

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Credits held by users" value={formatCredits(totals.balance)} />
        <StatCard label="Credits spent (all time)" value={formatCredits(totals.used)} />
        <StatCard label="Credits bought in Store" value={formatCredits(totals.bought)} />
        <StatCard label="Users out of credits" value={empty} tone={empty ? 'warning' : 'default'} />
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold">Credit rules</h2>
        {settingsLoading ? (
          <Loader2 className="h-4 w-4 mt-4 animate-spin text-muted-foreground" />
        ) : (
          <form className="mt-4 grid gap-5 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); saveSettings.mutate(); }}>
            <div className="space-y-1.5">
              <Label htmlFor="tpc">Tokens per credit</Label>
              <Input id="tpc" type="number" min={1} step={1} value={form.tokens_per_credit} onChange={(e) => setForm({ ...form, tokens_per_credit: e.target.value })} />
              <p className="text-[11px] text-muted-foreground">
                {tpcPreview > 0 ? `A 2,000-token answer costs ${formatCredits(tokensToCredits(2000, tpcPreview))} credits.` : 'Enter a number above 0.'}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="signup">Starting credits for each user</Label>
              <Input id="signup" type="number" min={0} step="0.01" value={form.signup_credits} onChange={(e) => setForm({ ...form, signup_credits: e.target.value })} />
              <p className="text-[11px] text-muted-foreground">Given once, the first time a user opens their wallet or uses AI.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="enabled">Limit AI with credits</Label>
              <div className="flex items-center gap-2 h-10">
                <Switch id="enabled" checked={form.credits_enabled} onCheckedChange={(v) => setForm({ ...form, credits_enabled: v })} />
                <span className="text-sm text-muted-foreground">{form.credits_enabled ? 'On — users need credits' : 'Off — AI is unlimited'}</span>
              </div>
            </div>
            <div className="md:col-span-3 flex justify-end">
              <Button type="submit" disabled={saveSettings.isPending || tpcPreview < 1} className="gap-1.5">
                {saveSettings.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save rules
              </Button>
            </div>
          </form>
        )}
      </section>

      <AICreditEarningRules />

      <section className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border flex-wrap">
          <h2 className="text-sm font-semibold">Wallets</h2>
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input value={q} onChange={(e) => setParams((p) => { const n = new URLSearchParams(p); if (e.target.value) n.set('q', e.target.value); else n.delete('q'); return n; }, { replace: true })}
              placeholder="Search users" className="h-8 pl-8 text-sm" aria-label="Search wallets" />
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">User</TableHead>
              <TableHead className="text-xs text-right">Balance</TableHead>
              <TableHead className="text-xs text-right hidden md:table-cell">Spent</TableHead>
              <TableHead className="text-xs text-right hidden md:table-cell">Bought</TableHead>
              <TableHead className="text-xs text-right hidden md:table-cell">Granted</TableHead>
              <TableHead className="text-xs text-right">Adjust</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {walletsLoading ? (
              <TableRow><TableCell colSpan={6} className="py-10 text-center"><Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" /></TableCell></TableRow>
            ) : rows.map(({ user, wallet }) => (
              <TableRow key={user.id}>
                <TableCell>
                  <div className="text-sm font-medium">{user.username}</div>
                  <div className="text-xs text-muted-foreground">{user.email}</div>
                </TableCell>
                <TableCell className="text-right tabular-nums text-sm">
                  {user.role === 'admin' ? <span className="text-muted-foreground">Unlimited</span>
                    : wallet ? <span className={wallet.balance <= 0 ? 'text-destructive font-medium' : ''}>{formatCredits(wallet.balance)}</span>
                    : <span className="text-muted-foreground text-xs">Not started</span>}
                </TableCell>
                <TableCell className="text-right tabular-nums text-sm hidden md:table-cell">{formatCredits(wallet?.lifetime_used)}</TableCell>
                <TableCell className="text-right tabular-nums text-sm hidden md:table-cell">{formatCredits(wallet?.lifetime_purchased)}</TableCell>
                <TableCell className="text-right tabular-nums text-sm hidden md:table-cell">{formatCredits(wallet?.lifetime_granted)}</TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAdjust({ user, amount: '50', reason: '' })}>Adjust</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="rounded-xl border border-border bg-card">
        <h2 className="px-4 py-3 border-b border-border text-sm font-semibold">Recent credit changes</h2>
        {txs.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">No credit changes yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {txs.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className={`w-20 tabular-nums font-medium ${Number(t.amount) >= 0 ? 'text-success' : 'text-destructive'}`}>
                  {Number(t.amount) >= 0 ? '+' : ''}{formatCredits(Number(t.amount))}
                </span>
                <span className="flex-1 min-w-0 truncate">{nameMap.get(t.user_id) ?? 'Unknown user'} · <span className="text-muted-foreground">{t.reason ?? KIND_LABEL[t.kind] ?? t.kind}</span></span>
                <span className="text-xs text-muted-foreground shrink-0">{new Date(t.created_at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={!!adjust} onOpenChange={(o) => !o && setAdjust(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Adjust credits for {adjust?.user.username}</DialogTitle>
            <DialogDescription>
              Current balance: {formatCredits(adjust ? walletMap.get(adjust.user.id)?.balance ?? Number(settings?.signup_credits ?? 0) : 0)} credits
            </DialogDescription>
          </DialogHeader>
          {adjust && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="adj-amount">Credits</Label>
                <Input id="adj-amount" type="number" step="0.01" min={0} value={adjust.amount} onChange={(e) => setAdjust({ ...adjust, amount: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adj-reason">Reason</Label>
                <Input id="adj-reason" value={adjust.reason} placeholder="e.g. Contest prize" onChange={(e) => setAdjust({ ...adjust, reason: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" className="gap-1" disabled={adjustMutation.isPending || !(Number(adjust?.amount) > 0)}
              onClick={() => adjust && adjustMutation.mutate({ userId: adjust.user.id, amount: -Math.abs(Number(adjust.amount)), reason: adjust.reason })}>
              <Minus className="h-3.5 w-3.5" /> Remove
            </Button>
            <Button className="gap-1" disabled={adjustMutation.isPending || !(Number(adjust?.amount) > 0)}
              onClick={() => adjust && adjustMutation.mutate({ userId: adjust.user.id, amount: Math.abs(Number(adjust.amount)), reason: adjust.reason })}>
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
