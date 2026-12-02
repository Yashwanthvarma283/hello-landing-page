import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, RefreshCw } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { featureLabel, fetchUsageAnalytics, type UsageAgg } from '@/lib/admin-api';
import { formatCredits } from '@/lib/ai-credits';
import { PageHeader, StatCard } from './AdminLayout';

const RANGES = [1, 7, 30, 90];
const STATUS_FILTERS = ['all', 'ok', 'out_of_credits', 'rate_limited', 'error'] as const;
const STATUS_LABEL: Record<string, string> = { all: 'All', ok: 'Successful', out_of_credits: 'No credits', rate_limited: 'Rate limited', error: 'Errors', invalid: 'Invalid key' };

const n = (v: number | null | undefined) => (Number(v) || 0).toLocaleString();
const ms = (v: number | null | undefined) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${v}ms`);

function statusVariant(s: string): 'secondary' | 'outline' | 'destructive' {
  return s === 'ok' ? 'secondary' : s === 'rate_limited' || s === 'out_of_credits' ? 'outline' : 'destructive';
}

function ShareBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
      <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
    </div>
  );
}

function BreakdownTable({ title, rows, name }: { title: string; rows: UsageAgg[]; name: (r: UsageAgg) => string }) {
  const max = Math.max(0, ...rows.map((r) => r.total_tokens));
  return (
    <div className="rounded-xl border border-border bg-card">
      <h2 className="px-4 py-3 border-b border-border text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">No usage in this period.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.key} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium truncate">{name(r)}</span>
                <span className="tabular-nums text-muted-foreground shrink-0">{n(r.total_tokens)} tokens</span>
              </div>
              <div className="mt-2"><ShareBar value={r.total_tokens} max={max} /></div>
              <div className="mt-1.5 flex gap-3 text-[11px] text-muted-foreground tabular-nums flex-wrap">
                <span>{n(r.requests)} requests</span>
                <span>{formatCredits(r.credits_used)} credits</span>
                <span>avg {ms(r.avg_latency_ms)}</span>
                {r.errors + r.rate_limited > 0 && <span className="text-destructive">{r.errors + r.rate_limited} failed</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AdminAIUsage() {
  const [params, setParams] = useSearchParams();
  const days = RANGES.includes(Number(params.get('days'))) ? Number(params.get('days')) : 7;
  const status = (params.get('log') ?? 'all') as (typeof STATUS_FILTERS)[number];
  const userQ = params.get('user') ?? '';
  const set = (k: string, v: string) => setParams((p) => { const x = new URLSearchParams(p); if (v) x.set(k, v); else x.delete(k); return x; }, { replace: true });

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-ai-usage', days],
    queryFn: () => fetchUsageAnalytics(days),
  });

  const t = data?.totals;
  const successRate = t && t.requests ? ((t.ok / t.requests) * 100).toFixed(1) : null;
  const chartData = useMemo(() => (data?.daily ?? []).map((d) => ({ ...d, label: new Date(d.date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) })), [data]);
  const users = useMemo(() => {
    const term = userQ.trim().toLowerCase();
    return (data?.byUser ?? []).filter((u) => !term || (u.username ?? '').toLowerCase().includes(term) || (u.email ?? '').toLowerCase().includes(term));
  }, [data, userQ]);
  const logs = useMemo(() => (data?.recent ?? []).filter((r) => {
    if (status === 'all') return true;
    if (status === 'error') return r.status === 'error' || r.status === 'invalid';
    return r.status === status;
  }), [data, status]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="AI usage"
        description="Requests, tokens and credits across every AI feature."
        actions={
          <>
            <div className="flex gap-1 p-1 rounded-lg bg-secondary/60" role="tablist" aria-label="Time range">
              {RANGES.map((r) => (
                <button key={r} role="tab" aria-selected={days === r} onClick={() => set('days', String(r))}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${days === r ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
                  {r === 1 ? '24h' : `${r}d`}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} aria-label="Refresh usage">
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            </Button>
          </>
        }
      />

      {isLoading ? (
        <div className="py-24 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : isError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">Could not load usage: {(error as Error)?.message}</div>
      ) : data && t && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Requests" value={n(t.requests)} hint={successRate ? `${successRate}% successful` : 'No requests'} />
            <StatCard label="Tokens" value={n(t.total_tokens)} hint={`${n(t.prompt_tokens)} in · ${n(t.completion_tokens)} out`} />
            <StatCard label="Credits spent" value={formatCredits(t.credits_used)} hint={`${formatCredits(data.creditsIn.purchased)} bought · ${formatCredits(data.creditsIn.granted)} granted`} />
            <StatCard label="Active users" value={n(t.users)} />
            <StatCard label="Avg response time" value={ms(t.avg_latency_ms)} hint={`95% under ${ms(t.p95_latency_ms)}`} />
            <StatCard label="Refused (no credits)" value={n(t.out_of_credits)} tone={t.out_of_credits ? 'warning' : 'default'} />
            <StatCard label="Rate limited" value={n(t.rate_limited)} tone={t.rate_limited ? 'warning' : 'default'} />
            <StatCard label="Errors" value={n(t.errors)} tone={t.errors ? 'danger' : 'default'} />
          </section>

          <section className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold">Daily activity</h2>
              {data.creditSettings && (
                <span className="text-xs text-muted-foreground">1 credit = {n(data.creditSettings.tokens_per_credit)} tokens</span>
              )}
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ left: -12, right: 8, top: 4 }}>
                  <defs>
                    <linearGradient id="reqFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis yAxisId="r" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <YAxis yAxisId="c" orientation="right" hide />
                  <Tooltip contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }} />
                  <Area yAxisId="r" type="monotone" dataKey="requests" name="Requests" stroke="hsl(var(--primary))" fill="url(#reqFill)" strokeWidth={2} />
                  <Area yAxisId="c" type="monotone" dataKey="credits" name="Credits" stroke="hsl(var(--muted-foreground))" fill="transparent" strokeDasharray="4 3" strokeWidth={1.5} />
                  <Area yAxisId="r" type="monotone" dataKey="errors" name="Failed" stroke="hsl(var(--destructive))" fill="transparent" strokeWidth={1.5} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="grid lg:grid-cols-2 gap-6">
            <BreakdownTable title="By feature" rows={data.byFeature} name={(r) => featureLabel(r.key)} />
            <BreakdownTable title="By model" rows={data.byModel} name={(r) => r.key} />
          </section>

          <section className="rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border flex-wrap">
              <h2 className="text-sm font-semibold">By user</h2>
              <Input value={userQ} onChange={(e) => set('user', e.target.value)} placeholder="Filter users" className="h-8 w-56 text-sm" aria-label="Filter users" />
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">User</TableHead>
                  <TableHead className="text-xs text-right">Requests</TableHead>
                  <TableHead className="text-xs text-right">Tokens</TableHead>
                  <TableHead className="text-xs text-right">Credits spent</TableHead>
                  <TableHead className="text-xs text-right">Balance</TableHead>
                  <TableHead className="text-xs hidden md:table-cell">Top feature</TableHead>
                  <TableHead className="text-xs hidden md:table-cell">Last active</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">No users in this period.</TableCell></TableRow>
                ) : users.map((u) => {
                  const top = Object.entries(u.features).sort((a, b) => b[1] - a[1])[0];
                  return (
                    <TableRow key={u.key}>
                      <TableCell>
                        <div className="text-sm font-medium">{u.username}</div>
                        <div className="text-xs text-muted-foreground">{u.email ?? ''}</div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm">{n(u.requests)}{u.out_of_credits > 0 && <span className="block text-[10px] text-warning">{u.out_of_credits} refused</span>}</TableCell>
                      <TableCell className="text-right tabular-nums text-sm">{n(u.total_tokens)}</TableCell>
                      <TableCell className="text-right tabular-nums text-sm">{formatCredits(u.credits_used)}</TableCell>
                      <TableCell className={`text-right tabular-nums text-sm ${u.balance != null && u.balance <= 0 ? 'text-destructive' : ''}`}>{u.balance == null ? '—' : formatCredits(u.balance)}</TableCell>
                      <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{top ? `${featureLabel(top[0])} (${top[1]})` : '—'}</TableCell>
                      <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{new Date(u.last_at).toLocaleString()}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </section>

          <section className="rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border flex-wrap">
              <h2 className="text-sm font-semibold">Recent requests</h2>
              <div className="flex gap-1 p-1 rounded-lg bg-secondary/60 overflow-x-auto" role="tablist" aria-label="Filter requests">
                {STATUS_FILTERS.map((s) => (
                  <button key={s} role="tab" aria-selected={status === s} onClick={() => set('log', s === 'all' ? '' : s)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium ${status === s ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
                    {STATUS_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Time</TableHead>
                  <TableHead className="text-xs">User</TableHead>
                  <TableHead className="text-xs">Feature</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs text-right">Tokens</TableHead>
                  <TableHead className="text-xs text-right">Credits</TableHead>
                  <TableHead className="text-xs text-right hidden md:table-cell">Time taken</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">No requests.</TableCell></TableRow>
                ) : logs.slice(0, 100).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{new Date(r.created_at).toLocaleString()}</TableCell>
                    <TableCell className="text-sm">{r.username}</TableCell>
                    <TableCell className="text-sm">
                      {featureLabel(r.feature)}
                      {r.model && <span className="block text-[10px] text-muted-foreground font-mono">{r.model}</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(r.status)} className="text-[10px]" title={r.error ?? undefined}>{STATUS_LABEL[r.status] ?? r.status}</Badge>
                      {r.error && r.status !== 'ok' && r.status !== 'out_of_credits' && <span className="block mt-1 max-w-[220px] truncate text-[10px] text-muted-foreground" title={r.error}>{r.error}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-sm">{n(r.total_tokens)}</TableCell>
                    <TableCell className="text-right tabular-nums text-sm">{formatCredits(r.credits_used)}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs text-muted-foreground hidden md:table-cell">{ms(r.latency_ms)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        </>
      )}
    </div>
  );
}
