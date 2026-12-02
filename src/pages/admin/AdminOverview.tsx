import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, CheckCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useUser } from '@/lib/user-context';
import { canModerate, fetchAdminUsers, fetchUsageAnalytics, isRestricted, setUserStatus } from '@/lib/admin-api';
import { fetchIssues } from '@/lib/supabase';
import { formatCredits } from '@/lib/ai-credits';
import { PageHeader, StatCard } from './AdminLayout';

export default function AdminOverview() {
  const { authUser, isAdmin, isModerator } = useUser();
  const actor = { isAdmin, isModerator, id: authUser?.id };
  const qc = useQueryClient();
  const { data: users = [], isLoading: usersLoading } = useQuery({ queryKey: ['admin-users'], queryFn: fetchAdminUsers });
  const { data: issues = [] } = useQuery({ queryKey: ['admin-issues'], queryFn: fetchIssues });
  const { data: usage } = useQuery({ queryKey: ['admin-ai-usage', 7], queryFn: () => fetchUsageAnalytics(7), enabled: isAdmin });

  const pending = users.filter((u) => u.status === 'pending');
  const openIssues = issues.filter((i) => i.status === 'open');
  const approve = useMutation({
    mutationFn: (id: string) => setUserStatus(id, 'approved'),
    onSuccess: () => { toast.success('Approved'); qc.invalidateQueries({ queryKey: ['admin-users'] }); },
    onError: (e: any) => toast.error(e?.message ?? 'Approval failed'),
  });

  const t = usage?.totals;
  const successRate = t && t.requests ? Math.round((t.ok / t.requests) * 100) : null;

  return (
    <div className="space-y-8">
      <PageHeader title="Overview" description="What needs your attention today." />

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Users" value={usersLoading ? '—' : users.length} hint={`${users.filter((u) => u.role !== 'user').length} staff`} />
        <StatCard label="Waiting for approval" value={pending.length} tone={pending.length ? 'warning' : 'default'} />
        <StatCard label="Open issues" value={openIssues.length} tone={openIssues.length ? 'warning' : 'default'} />
        <StatCard label="Blocked or banned" value={users.filter((u) => isRestricted(u.status)).length} />
      </section>

      {isAdmin && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold">AI in the last 7 days</h2>
            <Link to="/admin/ai/usage" className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">Full usage <ArrowRight className="h-3 w-3" /></Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Requests" value={t ? t.requests.toLocaleString() : '—'} hint={successRate != null ? `${successRate}% successful` : undefined} />
            <StatCard label="Tokens" value={t ? t.total_tokens.toLocaleString() : '—'} />
            <StatCard label="Credits spent" value={t ? formatCredits(t.credits_used) : '—'} />
            <StatCard label="Refused (no credits)" value={t ? t.out_of_credits : '—'} tone={t?.out_of_credits ? 'warning' : 'default'} />
          </div>
        </section>
      )}

      <section className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <h2 className="text-sm font-semibold">Waiting for approval</h2>
            <Link to="/admin/users?status=pending" className="text-xs text-muted-foreground hover:text-foreground">View all</Link>
          </div>
          {usersLoading ? (
            <div className="py-8 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
          ) : pending.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">No one is waiting.</p>
          ) : (
            <ul className="divide-y divide-border">
              {pending.slice(0, 5).map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{u.username}</p>
                    <p className="text-xs text-muted-foreground truncate">{u.email}{u.requested_role === 'admin' ? ' · requested admin' : ''}</p>
                  </div>
                  {canModerate(actor, u) && (
                    <Button size="sm" className="h-7 text-xs gap-1" disabled={approve.isPending} onClick={() => approve.mutate(u.id)}>
                      <CheckCircle className="h-3 w-3" /> Approve
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <h2 className="text-sm font-semibold">Open issues</h2>
            <Link to="/admin/issues" className="text-xs text-muted-foreground hover:text-foreground">View all</Link>
          </div>
          {openIssues.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">All caught up.</p>
          ) : (
            <ul className="divide-y divide-border">
              {openIssues.slice(0, 5).map((i) => (
                <li key={i.id} className="px-4 py-3">
                  <p className="text-sm font-medium truncate">{i.page_title || i.page_url}</p>
                  <p className="text-xs text-muted-foreground line-clamp-1">{i.comment}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
