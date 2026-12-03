import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { REWARD_PRESETS, REWARD_PRESET_CATEGORIES, LIVE_REWARD_KEYS, toRuleKey } from '@/lib/reward-presets';

export interface NewRewardRule {
  key: string;
  label: string;
  description: string;
  amount: number;
  per_day_limit: number | null;
  enabled: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** coins = whole coins, credits = AI credits (2 decimals). */
  currency: 'coins' | 'credits';
  existingKeys: string[];
  saving?: boolean;
  onSave: (rule: NewRewardRule) => void;
}

const CUSTOM = '__custom__';
const empty = { preset: '', key: '', label: '', description: '', amount: '', perDay: '1', enabled: true, keyTouched: false };

export default function RewardRuleDialog({ open, onOpenChange, currency, existingKeys, saving, onSave }: Props) {
  const [f, setF] = useState(empty);
  useEffect(() => { if (open) setF(empty); }, [open]);
  const taken = useMemo(() => new Set(existingKeys), [existingKeys]);
  const unit = currency === 'coins' ? 'Coins' : 'AI credits';

  const pick = (value: string) => {
    if (value === CUSTOM) { setF({ ...empty, preset: CUSTOM }); return; }
    const r = REWARD_PRESETS.find((x) => x.key === value);
    if (!r) return;
    setF({
      preset: value, key: r.key, label: r.label, description: r.description,
      amount: String(currency === 'coins' ? r.coins : r.credits || 1),
      perDay: r.perDayLimit == null ? '' : String(r.perDayLimit), enabled: true, keyTouched: true,
    });
  };

  const key = f.keyTouched ? f.key : toRuleKey(f.label);
  const amount = Number(f.amount);
  const amountOk = currency === 'coins' ? Number.isInteger(amount) && amount > 0 : amount > 0;
  const perDay = f.perDay.trim() === '' ? null : Number(f.perDay);
  const perDayOk = perDay === null || (Number.isInteger(perDay) && perDay > 0);
  const keyOk = /^[a-z0-9_]{3,60}$/.test(key) && !taken.has(key);
  const canSave = !!f.label.trim() && keyOk && amountOk && perDayOk && !saving;
  const live = (LIVE_REWARD_KEYS as readonly string[]).includes(key);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add a way to earn {unit.toLowerCase()}</DialogTitle>
          <DialogDescription>Pick a ready-made activity or describe your own, then set how much it pays.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="reward-preset">Activity</Label>
            <Select value={f.preset} onValueChange={pick}>
              <SelectTrigger id="reward-preset" aria-label="Activity"><SelectValue placeholder={`Choose from ${REWARD_PRESETS.length} activities…`} /></SelectTrigger>
              <SelectContent className="max-h-80">
                <SelectItem value={CUSTOM}>Custom activity…</SelectItem>
                <SelectSeparator />
                {REWARD_PRESET_CATEGORIES.map((cat) => (
                  <SelectGroup key={cat}>
                    <SelectLabel>{cat}</SelectLabel>
                    {REWARD_PRESETS.filter((r) => r.category === cat).map((r) => (
                      <SelectItem key={r.key} value={r.key} disabled={taken.has(r.key)}>
                        {r.label}{taken.has(r.key) ? ' · already added' : r.live ? ' · live' : ''}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>

          {f.preset && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="reward-label">Name shown to users</Label>
                  <Input id="reward-label" value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="reward-desc">Description</Label>
                  <Textarea id="reward-desc" rows={2} value={f.description} maxLength={240} onChange={(e) => setF({ ...f, description: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reward-amount">{unit} per reward</Label>
                  <Input id="reward-amount" type="number" min={currency === 'coins' ? 1 : 0.01} step={currency === 'coins' ? 1 : 0.01} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reward-limit">Times per day</Label>
                  <Input id="reward-limit" type="number" min={1} step={1} placeholder="No limit" value={f.perDay} onChange={(e) => setF({ ...f, perDay: e.target.value })} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="reward-key">Activity code</Label>
                  <Input id="reward-key" value={key} onChange={(e) => setF({ ...f, key: e.target.value, keyTouched: true })} className="font-mono text-xs" />
                  <p className="text-[11px] text-muted-foreground">
                    {taken.has(key) ? 'This activity already has a rule.' : !/^[a-z0-9_]{3,60}$/.test(key) ? 'Use 3–60 lowercase letters, numbers or underscores.' : 'Used by the app to recognise the activity.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                <div className="flex items-center gap-2 text-sm">
                  <Switch id="reward-enabled" checked={f.enabled} onCheckedChange={(v) => setF({ ...f, enabled: v })} />
                  <Label htmlFor="reward-enabled">Active</Label>
                </div>
                {live
                  ? <Badge variant="secondary">Pays out now</Badge>
                  : <Badge variant="outline">Pays out once the app tracks this activity</Badge>}
              </div>
            </>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={!canSave}
            onClick={() => onSave({ key, label: f.label.trim(), description: f.description.trim(), amount, per_day_limit: perDay, enabled: f.enabled })}
          >
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Add rule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
