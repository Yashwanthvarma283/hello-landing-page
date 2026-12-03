import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { toRuleKey } from '@/lib/reward-presets';

export interface NewStoreItem {
  slug: string;
  name: string;
  description: string | null;
  category: string;
  price: number;
  icon: string | null;
  enabled: boolean;
  sort_order: number;
  meta: Record<string, unknown>;
}

export const STORE_CATEGORIES = [
  { value: 'ai_credits', label: 'AI credit pack' },
  { value: 'utility', label: 'Power-up' },
  { value: 'cosmetic', label: 'Cosmetic' },
  { value: 'theme', label: 'Theme' },
  { value: 'bundle', label: 'Bundle' },
  { value: 'collectible', label: 'Collectible' },
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingSlugs: string[];
  nextSortOrder: number;
  saving?: boolean;
  onSave: (item: NewStoreItem) => void;
}

const blank = { name: '', slug: '', slugTouched: false, description: '', category: 'ai_credits', price: '100', icon: '✨', credits: '50', hours: '', oneTime: false, enabled: true };

export default function StoreItemDialog({ open, onOpenChange, existingSlugs, nextSortOrder, saving, onSave }: Props) {
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF(blank); }, [open]);
  const taken = useMemo(() => new Set(existingSlugs), [existingSlugs]);

  const slug = f.slugTouched ? f.slug : toRuleKey(f.name);
  const price = Number(f.price);
  const credits = Number(f.credits);
  const hours = f.hours.trim() === '' ? null : Number(f.hours);
  const isPack = f.category === 'ai_credits';
  const errors = {
    name: !f.name.trim() ? 'Enter a name.' : '',
    slug: !/^[a-z0-9_]{3,60}$/.test(slug) ? 'Use 3–60 lowercase letters, numbers or underscores.' : taken.has(slug) ? 'Another item already uses this code.' : '',
    price: !(Number.isInteger(price) && price > 0) ? 'Price must be a whole number of coins above 0.' : '',
    credits: isPack && !(credits > 0) ? 'Credits must be above 0.' : '',
    hours: !isPack && hours !== null && !(Number.isInteger(hours) && hours > 0) ? 'Use whole hours above 0, or leave empty.' : '',
  };
  const canSave = !Object.values(errors).some(Boolean) && !saving;

  const submit = () => {
    const meta: Record<string, unknown> = { custom: true };
    if (isPack) meta.credits = Math.round(credits * 100) / 100;
    else {
      if (hours !== null) meta.duration_hours = hours;
      if (f.oneTime) meta.consumable = true;
    }
    onSave({
      slug, name: f.name.trim(), description: f.description.trim() || null, category: f.category,
      price, icon: f.icon.trim() || null, enabled: f.enabled, sort_order: nextSortOrder, meta,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add store item</DialogTitle>
          <DialogDescription>Users buy it with coins. AI credit packs go straight into the buyer’s AI credits wallet.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="item-category">Type</Label>
            <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}>
              <SelectTrigger id="item-category" aria-label="Type"><SelectValue /></SelectTrigger>
              <SelectContent>
                {STORE_CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="item-name">Name</Label>
            <Input id="item-name" value={f.name} maxLength={80} placeholder={isPack ? 'AI Credits · 1000' : 'Weekend XP Boost'} onChange={(e) => setF({ ...f, name: e.target.value })} />
            {f.name && errors.name && <p className="text-[11px] text-destructive">{errors.name}</p>}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="item-desc">Description</Label>
            <Textarea id="item-desc" rows={2} maxLength={240} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="item-price">Price (coins)</Label>
            <Input id="item-price" type="number" min={1} step={1} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
            {errors.price && <p className="text-[11px] text-destructive">{errors.price}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="item-icon">Icon (emoji)</Label>
            <Input id="item-icon" maxLength={4} value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} />
          </div>
          {isPack ? (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="item-credits">AI credits in the pack</Label>
              <Input id="item-credits" type="number" min={0.01} step={0.01} value={f.credits} onChange={(e) => setF({ ...f, credits: e.target.value })} />
              {errors.credits && <p className="text-[11px] text-destructive">{errors.credits}</p>}
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="item-hours">Lasts for (hours)</Label>
                <Input id="item-hours" type="number" min={1} step={1} placeholder="Never expires" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} />
                {errors.hours && <p className="text-[11px] text-destructive">{errors.hours}</p>}
              </div>
              <div className="flex items-end gap-2 pb-2">
                <Switch id="item-onetime" checked={f.oneTime} onCheckedChange={(v) => setF({ ...f, oneTime: v })} />
                <Label htmlFor="item-onetime">One-time use</Label>
              </div>
            </>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="item-slug">Item code</Label>
            <Input id="item-slug" className="font-mono text-xs" value={slug} onChange={(e) => setF({ ...f, slug: e.target.value, slugTouched: true })} />
            <p className={`text-[11px] ${errors.slug && (f.name || f.slugTouched) ? 'text-destructive' : 'text-muted-foreground'}`}>
              {errors.slug && (f.name || f.slugTouched) ? errors.slug : 'Filled in from the name. It cannot be changed later.'}
            </p>
          </div>
          <div className="flex items-center gap-2 sm:col-span-2 rounded-lg border border-border p-3">
            <Switch id="item-enabled" checked={f.enabled} onCheckedChange={(v) => setF({ ...f, enabled: v })} />
            <Label htmlFor="item-enabled">{f.enabled ? 'On sale now' : 'Hidden from the store'}</Label>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!canSave} onClick={submit}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Add item
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
