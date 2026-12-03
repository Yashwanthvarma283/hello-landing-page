import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Coins, Loader2, Plus, Save, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useUser } from '@/lib/user-context';
import {
  fetchRewardRules, fetchStoreItems, adminAdjustCoins,
  adminUpdateRule, adminUpdateItem, adminCreateItem, adminDeleteItem, adminCreateRule,
  type CoinRewardRule, type StoreItem,
} from '@/lib/coins';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from './admin/AdminLayout';
import RewardRuleDialog, { type NewRewardRule } from '@/components/admin/RewardRuleDialog';
import StoreItemDialog, { STORE_CATEGORIES, type NewStoreItem } from '@/components/admin/StoreItemDialog';
import { LIVE_REWARD_KEYS } from '@/lib/reward-presets';

interface UserLite { id: string; username: string; email: string | null; balance: number; }

export default function AdminCoins() {
  const { isAdmin, isModerator, loading: userLoading } = useUser();
  const isStaff = isAdmin || isModerator;
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'users';
  const [rules, setRules] = useState<CoinRewardRule[]>([]);
  const [items, setItems] = useState<StoreItem[]>([]);
  const [users, setUsers] = useState<UserLite[]>([]);
  const [search, setSearch] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<{ user: UserLite; amount: string; reason: string } | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [ruleDialog, setRuleDialog] = useState(false);
  const [itemDialog, setItemDialog] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadUsers = async () => {
    const { data: profiles } = await (supabase as any).from('profiles').select('id, username, email').neq('status', 'deleted').limit(500);
    const { data: coins } = await (supabase as any).from('user_coins').select('user_id, balance');
    const map = new Map<string, number>();
    (coins ?? []).forEach((c: any) => map.set(c.user_id, c.balance));
    setUsers((profiles ?? []).map((p: any) => ({ ...p, balance: map.get(p.id) ?? 0 })));
  };

  const refresh = async () => {
    const [r, i] = await Promise.all([fetchRewardRules(), fetchStoreItems()]);
    setRules(r); setItems(i);
    await loadUsers();
  };

  useEffect(() => { if (isStaff) refresh(); /* eslint-disable-next-line */ }, [isStaff]);

  if (userLoading) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (!isStaff) return <Navigate to="/" replace />;

  const doAdjust = async (uid: string, amount: number, reason: string) => {
    setAdjusting(true);
    const { error } = await adminAdjustCoins(uid, amount, reason || 'Staff adjustment');
    setAdjusting(false);
    if (error) toast.error(error.message);
    else { toast.success(`${amount > 0 ? 'Added' : 'Removed'} ${Math.abs(amount)} coins`); setAdjust(null); loadUsers(); }
  };

  const saveRule = async (rule: CoinRewardRule) => {
    setSavingKey(rule.key);
    const { error } = await adminUpdateRule(rule.key, { amount: rule.amount, enabled: rule.enabled, per_day_limit: rule.per_day_limit });
    setSavingKey(null);
    if (error) toast.error(error.message); else toast.success('Saved');
  };

  const saveItem = async (it: StoreItem) => {
    setSavingKey(it.id);
    const { error } = await adminUpdateItem(it.id, { price: it.price, enabled: it.enabled });
    setSavingKey(null);
    if (error) toast.error(error.message); else toast.success('Saved');
  };

  const createRule = async (r: NewRewardRule) => {
    setCreating(true);
    const { error } = await adminCreateRule({ key: r.key, label: r.label, description: r.description || null, amount: r.amount, enabled: r.enabled, per_day_limit: r.per_day_limit });
    setCreating(false);
    if (error) toast.error(error.message);
    else { toast.success(`Added “${r.label}”`); setRuleDialog(false); setRules(await fetchRewardRules()); }
  };

  const createItem = async (it: NewStoreItem) => {
    setCreating(true);
    const { error } = await adminCreateItem(it);
    setCreating(false);
    if (error) toast.error(error.message);
    else { toast.success(`Added “${it.name}” to the store`); setItemDialog(false); setItems(await fetchStoreItems()); }
  };

  const removeItem = async (it: StoreItem) => {
    if (!window.confirm(`Remove “${it.name}” from the store? Users who bought it keep it.`)) return;
    const { error } = await adminDeleteItem(it.id);
    if (error) toast.error(error.message);
    else { toast.success('Item removed'); setItems(await fetchStoreItems()); }
  };

  const categoryLabel = (c: string) => STORE_CATEGORIES.find((x) => x.value === c)?.label ?? c;

  const filteredUsers = users.filter(u =>
    !search || u.username?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <PageHeader title="Coins & store" description="Balances, reward amounts and store prices, including AI credit packs." />

      <Tabs value={tab} onValueChange={(v) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', v); return n; }, { replace: true })}>
        <TabsList>
          <TabsTrigger value="users">Balances</TabsTrigger>
          <TabsTrigger value="rules">Rewards</TabsTrigger>
          <TabsTrigger value="items">Store items</TabsTrigger>
        </TabsList>

        <TabsContent value="users" className="space-y-3 mt-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search username or email…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search balances" />
          </div>
          <Card className="divide-y divide-border">
            {filteredUsers.map(u => (
              <div key={u.id} className="flex items-center justify-between p-3 gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{u.username || u.email}</div>
                  <div className="text-xs text-muted-foreground truncate">{u.email}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1 text-sm font-semibold tabular-nums w-20 justify-end">
                    <Coins className="h-3.5 w-3.5 text-amber-500" /> {u.balance}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => setAdjust({ user: u, amount: '100', reason: '' })}>Adjust</Button>
                </div>
              </div>
            ))}
            {!filteredUsers.length && <div className="p-6 text-center text-sm text-muted-foreground">No users.</div>}
          </Card>
        </TabsContent>

        <TabsContent value="rules" className="space-y-2 mt-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-muted-foreground">Coins users earn for each activity. Rules marked “waiting” pay out once the app reports that activity.</p>
            <Button size="sm" className="gap-1.5" onClick={() => setRuleDialog(true)}><Plus className="h-3.5 w-3.5" /> Add earning rule</Button>
          </div>
          {rules.map((r, idx) => (
            <Card key={r.key} className="p-3 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[200px]">
                <div className="text-sm font-medium flex items-center gap-2">
                  {r.label}
                  {!(LIVE_REWARD_KEYS as readonly string[]).includes(r.key) && <span className="text-[10px] font-normal text-muted-foreground border border-border rounded px-1.5">waiting</span>}
                </div>
                <div className="text-xs text-muted-foreground">{r.description}{r.per_day_limit ? ` · up to ${r.per_day_limit}× a day` : ''}</div>
              </div>
              <label className="text-xs text-muted-foreground">Amount</label>
              <Input type="number" className="w-24" value={r.amount}
                onChange={e => { const v = [...rules]; v[idx] = { ...r, amount: Number(e.target.value) }; setRules(v); }} />
              <Switch checked={r.enabled} onCheckedChange={(v) => { const arr = [...rules]; arr[idx] = { ...r, enabled: v }; setRules(arr); }} aria-label={`Enable ${r.label}`} />
              <Button size="sm" onClick={() => saveRule(rules[idx])} disabled={savingKey === r.key} aria-label={`Save ${r.label}`}>
                {savingKey === r.key ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
              </Button>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="items" className="space-y-2 mt-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-muted-foreground">Prices are in coins. Turn an item off to hide it from the store.</p>
            <Button size="sm" className="gap-1.5" onClick={() => setItemDialog(true)}><Plus className="h-3.5 w-3.5" /> Add store item</Button>
          </div>
          {items.map((it, idx) => (
            <Card key={it.id} className="p-3 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[200px]">
                <div className="text-sm font-medium">{it.icon ? `${it.icon} ` : ''}{it.name}</div>
                <div className="text-xs text-muted-foreground">
                  {it.category === 'ai_credits' ? `AI credit pack · ${Number((it.meta as any)?.credits) || 0} credits` : `${categoryLabel(it.category)}${it.description ? ` · ${it.description}` : ''}`}
                </div>
              </div>
              <label className="text-xs text-muted-foreground">Price</label>
              <Input type="number" className="w-24" value={it.price}
                onChange={e => { const v = [...items]; v[idx] = { ...it, price: Number(e.target.value) }; setItems(v); }} />
              <Switch checked={it.enabled} onCheckedChange={(v) => { const arr = [...items]; arr[idx] = { ...it, enabled: v }; setItems(arr); }} aria-label={`Sell ${it.name}`} />
              <Button size="sm" onClick={() => saveItem(items[idx])} disabled={savingKey === it.id} aria-label={`Save ${it.name}`}>
                {savingKey === it.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
              </Button>
              {(it.meta as any)?.custom && (
                <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => removeItem(it)} aria-label={`Remove ${it.name}`}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              )}
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      <RewardRuleDialog open={ruleDialog} onOpenChange={setRuleDialog} currency="coins" existingKeys={rules.map((r) => r.key)} saving={creating} onSave={createRule} />
      <StoreItemDialog open={itemDialog} onOpenChange={setItemDialog} existingSlugs={items.map((i) => i.slug)}
        nextSortOrder={items.reduce((m, i) => Math.max(m, i.sort_order ?? 0), 0) + 1} saving={creating} onSave={createItem} />

      <Dialog open={!!adjust} onOpenChange={(o) => !o && setAdjust(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Adjust coins for {adjust?.user.username}</DialogTitle>
            <DialogDescription>Current balance: {adjust?.user.balance ?? 0} coins</DialogDescription>
          </DialogHeader>
          {adjust && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="coin-amount">Coins</Label>
                <Input id="coin-amount" type="number" min={1} value={adjust.amount} onChange={(e) => setAdjust({ ...adjust, amount: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="coin-reason">Reason</Label>
                <Input id="coin-reason" value={adjust.reason} placeholder="e.g. Contest prize" onChange={(e) => setAdjust({ ...adjust, reason: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={adjusting || !(Number(adjust?.amount) > 0)}
              onClick={() => adjust && doAdjust(adjust.user.id, -Math.abs(Math.round(Number(adjust.amount))), adjust.reason)}>Remove</Button>
            <Button disabled={adjusting || !(Number(adjust?.amount) > 0)}
              onClick={() => adjust && doAdjust(adjust.user.id, Math.abs(Math.round(Number(adjust.amount))), adjust.reason)}>
              {adjusting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
