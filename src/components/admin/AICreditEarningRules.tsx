import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  adminDeleteAICreditRule, adminSaveAICreditRule, fetchAICreditRules, type AICreditRewardRule,
} from '@/lib/coins';
import { LIVE_REWARD_KEYS } from '@/lib/reward-presets';
import RewardRuleDialog, { type NewRewardRule } from './RewardRuleDialog';

const KEY = ['admin-ai-credit-rules'];

export default function AICreditEarningRules() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({ queryKey: KEY, queryFn: fetchAICreditRules });
  const [rows, setRows] = useState<AICreditRewardRule[]>([]);
  const [adding, setAdding] = useState(false);
  useEffect(() => setRows(data), [data]);

  const save = useMutation({
    mutationFn: async (v: { rule: AICreditRewardRule; isNew?: boolean }) => {
      const { error } = await adminSaveAICreditRule(v.rule, v.isNew);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      toast.success(v.isNew ? `Added “${v.rule.label}”` : 'Saved');
      if (v.isNew) setAdding(false);
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e: any) => toast.error(e?.message ?? 'Could not save'),
  });

  const remove = useMutation({
    mutationFn: async (rule: AICreditRewardRule) => {
      const { error } = await adminDeleteAICreditRule(rule.key);
      if (error) throw error;
    },
    onSuccess: () => { toast.success('Rule removed'); qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e: any) => toast.error(e?.message ?? 'Could not remove'),
  });

  const add = (r: NewRewardRule) => save.mutate({ rule: { ...r, description: r.description || null }, isNew: true });

  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border flex-wrap">
        <div>
          <h2 className="text-sm font-semibold">Ways to earn AI credits</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Free credits users get for activities. They stack with any coins set for the same activity.</p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" /> Add earning rule</Button>
      </div>
      {isLoading ? (
        <Loader2 className="h-4 w-4 m-6 animate-spin text-muted-foreground" />
      ) : rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">No earning rules yet. Add one to reward users with free credits.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r, idx) => {
            const live = (LIVE_REWARD_KEYS as readonly string[]).includes(r.key);
            const set = (patch: Partial<AICreditRewardRule>) => setRows((all) => all.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
            return (
              <li key={r.key} className="flex items-center gap-3 px-4 py-3 flex-wrap">
                <div className="flex-1 min-w-[200px]">
                  <div className="text-sm font-medium flex items-center gap-2">
                    {r.label}
                    {!live && <span className="text-[10px] font-normal text-muted-foreground border border-border rounded px-1.5">waiting</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">{r.description}{r.per_day_limit ? ` · up to ${r.per_day_limit}× a day` : ''}</div>
                </div>
                <label className="text-xs text-muted-foreground" htmlFor={`credit-rule-${r.key}`}>Credits</label>
                <Input id={`credit-rule-${r.key}`} type="number" min={0.01} step={0.01} className="w-24" value={r.amount} onChange={(e) => set({ amount: Number(e.target.value) })} />
                <Switch checked={r.enabled} onCheckedChange={(v) => set({ enabled: v })} aria-label={`Enable ${r.label}`} />
                <Button size="sm" onClick={() => save.mutate({ rule: rows[idx] })} disabled={save.isPending || !(r.amount > 0)} aria-label={`Save ${r.label}`}>
                  <Save className="h-3 w-3" />
                </Button>
                <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" aria-label={`Remove ${r.label}`}
                  onClick={() => window.confirm(`Remove “${r.label}”?`) && remove.mutate(r)}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <RewardRuleDialog open={adding} onOpenChange={setAdding} currency="credits" existingKeys={rows.map((r) => r.key)} saving={save.isPending} onSave={add} />
    </section>
  );
}
