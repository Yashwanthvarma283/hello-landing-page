import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, RefreshCw, Send, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { addIssueMessage, fetchIssueMessages, fetchIssues, updateIssueStatus, type DbIssue } from '@/lib/supabase';
import { useUser } from '@/lib/user-context';
import { PageHeader } from './AdminLayout';

const FILTERS = [
  { id: 'open', label: 'Open' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'all', label: 'All' },
] as const;

export default function AdminIssues() {
  const { authUser } = useUser();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filter = params.get('status') ?? 'open';
  const [selected, setSelected] = useState<DbIssue | null>(null);
  const [reply, setReply] = useState('');

  const { data: issues = [], isLoading, isFetching, refetch } = useQuery({ queryKey: ['admin-issues'], queryFn: fetchIssues });
  const { data: thread = [], isLoading: threadLoading } = useQuery({
    queryKey: ['admin-issue-thread', selected?.id],
    queryFn: () => fetchIssueMessages(selected!.id),
    enabled: !!selected,
  });

  const counts = useMemo(() => ({
    open: issues.filter((i) => i.status === 'open').length,
    resolved: issues.filter((i) => i.status !== 'open').length,
    all: issues.length,
  }), [issues]);
  const visible = issues.filter((i) => filter === 'all' || (filter === 'open' ? i.status === 'open' : i.status !== 'open'));

  const resolve = useMutation({
    mutationFn: (i: DbIssue) => updateIssueStatus(i.id, i.status === 'open' ? 'resolved' : 'open'),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-issues'] }); toast.success('Issue updated'); },
    onError: () => toast.error('Could not update the issue'),
  });

  const send = useMutation({
    mutationFn: async () => {
      if (!selected || !authUser || !reply.trim()) return;
      await addIssueMessage(selected.id, authUser.id, 'admin', reply.trim());
      if (selected.status === 'open') await updateIssueStatus(selected.id, 'resolved');
    },
    onSuccess: () => {
      setReply('');
      qc.invalidateQueries({ queryKey: ['admin-issue-thread', selected?.id] });
      qc.invalidateQueries({ queryKey: ['admin-issues'] });
      toast.success('Reply sent');
      setSelected(null);
    },
    onError: () => toast.error('Could not send the reply'),
  });

  return (
    <div>
      <PageHeader
        title="Support issues"
        description="Reports and sign-up requests from users."
        actions={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        }
      />
      <div className="flex gap-1 p-1 rounded-lg bg-secondary/60 w-fit mb-4" role="tablist" aria-label="Filter issues">
        {FILTERS.map((f) => (
          <button key={f.id} role="tab" aria-selected={filter === f.id}
            onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.set('status', f.id); return n; }, { replace: true })}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${filter === f.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
            {f.label} <span className="ml-1 tabular-nums text-muted-foreground">{counts[f.id]}</span>
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card divide-y divide-border">
        {isLoading ? (
          <div className="py-12 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : visible.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">Nothing here.</p>
        ) : visible.map((i) => (
          <div key={i.id} className="flex items-start gap-4 p-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium">{i.page_title || i.page_url}</span>
                <Badge variant={i.status === 'open' ? 'destructive' : 'secondary'} className="text-[10px]">{i.status}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground line-clamp-2">{i.comment}</p>
              <p className="mt-1.5 text-[11px] text-muted-foreground">{i.user_email ?? 'Unknown user'} · {new Date(i.created_at).toLocaleString()}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => resolve.mutate(i)} disabled={resolve.isPending}>
                {i.status === 'open' ? <><CheckCircle className="h-3 w-3 mr-1" />Resolve</> : 'Reopen'}
              </Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setSelected(i); setReply(''); }}>Open</Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{selected?.page_title || 'Issue'}</DialogTitle>
            <DialogDescription>{selected?.user_email} · {selected?.page_url}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[320px] overflow-y-auto space-y-3 rounded-lg bg-secondary/40 p-3">
            {threadLoading ? (
              <Loader2 className="h-4 w-4 animate-spin mx-auto text-muted-foreground" />
            ) : thread.length === 0 ? (
              <p className="text-xs text-center text-muted-foreground">No messages yet.</p>
            ) : thread.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.sender_role === 'admin' ? 'items-end' : 'items-start'}`}>
                <span className="text-[10px] text-muted-foreground mb-0.5">{m.sender_role === 'admin' ? 'Staff' : 'User'} · {new Date(m.created_at).toLocaleString()}</span>
                <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.sender_role === 'admin' ? 'bg-primary text-primary-foreground' : 'bg-card border border-border'}`}>{m.message}</div>
              </div>
            ))}
          </div>
          <Textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply…" rows={3} aria-label="Reply" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>Close</Button>
            <Button onClick={() => send.mutate()} disabled={!reply.trim() || send.isPending} className="gap-1.5">
              {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send reply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
