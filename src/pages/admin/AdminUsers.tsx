import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  CheckCircle, Ban, XCircle, MoreHorizontal, Pencil, Trash2, Loader2, Search, RotateCcw, ShieldAlert, RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useUser } from '@/lib/user-context';
import {
  type AdminUser, type StaffRole, canChangeRoles, canModerate, fetchAdminUsers, isRestricted, setUserRole, setUserStatus,
} from '@/lib/admin-api';
import { PageHeader } from './AdminLayout';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'restricted', label: 'Blocked & banned' },
  { id: 'staff', label: 'Staff' },
] as const;

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending', approved: 'Approved', blocked: 'Blocked', temporarily_banned: 'Banned',
};

function StatusBadge({ user }: { user: AdminUser }) {
  const variant = user.status === 'approved' ? 'secondary' : user.status === 'pending' ? 'outline' : 'destructive';
  return (
    <div className="flex flex-col gap-0.5">
      <Badge variant={variant} className="w-fit text-[10px]">{STATUS_LABEL[user.status] ?? user.status}</Badge>
      {user.status === 'temporarily_banned' && user.ban_until && (
        <span className="text-[10px] text-muted-foreground">until {new Date(user.ban_until).toLocaleDateString()}</span>
      )}
    </div>
  );
}

function RoleBadge({ role }: { role: StaffRole }) {
  if (role === 'user') return <span className="text-xs text-muted-foreground">User</span>;
  return <Badge variant={role === 'admin' ? 'default' : 'secondary'} className="text-[10px]">{role === 'admin' ? 'Admin' : 'Moderator'}</Badge>;
}

type DialogState =
  | { type: 'ban' | 'block' | 'delete' | 'edit'; user: AdminUser }
  | null;

export default function AdminUsers() {
  const { authUser, isAdmin, isModerator } = useUser();
  const actor = { isAdmin, isModerator, id: authUser?.id };
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const filter = params.get('status') ?? 'all';
  const setParam = (k: string, v: string) =>
    setParams((p) => { const n = new URLSearchParams(p); if (v && !(k === 'status' && v === 'all')) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const { data: users = [], isLoading, isError, refetch, isFetching } = useQuery({ queryKey: ['admin-users'], queryFn: fetchAdminUsers });
  const [dialog, setDialog] = useState<DialogState>(null);
  const [banDays, setBanDays] = useState('7');
  const [edit, setEdit] = useState({ username: '', status: 'approved', role: 'user' as StaffRole, password: '' });

  const counts = useMemo(() => ({
    all: users.length,
    pending: users.filter((u) => u.status === 'pending').length,
    approved: users.filter((u) => u.status === 'approved').length,
    restricted: users.filter((u) => isRestricted(u.status)).length,
    staff: users.filter((u) => u.role !== 'user').length,
  }), [users]);

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === 'pending' && u.status !== 'pending') return false;
      if (filter === 'approved' && u.status !== 'approved') return false;
      if (filter === 'restricted' && !isRestricted(u.status)) return false;
      if (filter === 'staff' && u.role === 'user') return false;
      if (!term) return true;
      return u.username?.toLowerCase().includes(term) || (u.email ?? '').toLowerCase().includes(term) || u.id.startsWith(term);
    });
  }, [users, q, filter]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['admin-users'] });

  const statusMutation = useMutation({
    mutationFn: async (v: { user: AdminUser; status: string; banUntil?: string | null; promoteTo?: StaffRole }) => {
      await setUserStatus(v.user.id, v.status, v.banUntil ?? null);
      if (v.promoteTo && v.promoteTo !== v.user.role) await setUserRole(v.user.id, v.promoteTo);
    },
    onSuccess: (_d, v) => {
      toast.success(`${v.user.username}: ${STATUS_LABEL[v.status] ?? v.status}${v.promoteTo && v.promoteTo !== 'user' ? ` as ${v.promoteTo}` : ''}`);
      setDialog(null);
      invalidate();
    },
    onError: (e: any) => toast.error(e?.message ?? 'Update failed'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (user: AdminUser) => {
      const { error } = await supabase.rpc('admin_delete_user', { target_user_id: user.id });
      if (error) throw error;
    },
    onSuccess: (_d, user) => { toast.success(`${user.username} deleted`); setDialog(null); invalidate(); },
    onError: (e: any) => toast.error(e?.message ?? 'Delete failed'),
  });

  const editMutation = useMutation({
    mutationFn: async ({ user, form }: { user: AdminUser; form: typeof edit }) => {
      if (isAdmin && form.username.trim() && form.username !== user.username) {
        const { error } = await supabase.rpc('admin_reset_username', { target_user_id: user.id, new_username: form.username.trim() });
        if (error) throw error;
      }
      if (form.status !== user.status) await setUserStatus(user.id, form.status, form.status === 'temporarily_banned' ? user.ban_until : null);
      if (form.role !== user.role) {
        if (!canChangeRoles(actor)) throw new Error('Only admins can change roles.');
        await setUserRole(user.id, form.role);
      }
      if (isAdmin && form.password.trim()) {
        if (form.password.trim().length < 8) throw new Error('Password must be at least 8 characters.');
        const { error } = await supabase.rpc('admin_reset_password', { target_user_id: user.id, new_password: form.password.trim() });
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success('User updated'); setDialog(null); invalidate(); },
    onError: (e: any) => toast.error(e?.message ?? 'Update failed'),
  });

  const openEdit = (user: AdminUser) => {
    setEdit({ username: user.username, status: user.status, role: user.role, password: '' });
    setDialog({ type: 'edit', user });
  };

  const busy = statusMutation.isPending || deleteMutation.isPending || editMutation.isPending;

  return (
    <div>
      <PageHeader
        title="Users"
        description={isAdmin ? 'Approve sign-ups, manage access and assign roles.' : 'Approve sign-ups and manage access for regular users.'}
        actions={
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        }
      />

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
        <div className="flex gap-1 p-1 rounded-lg bg-secondary/60 overflow-x-auto" role="tablist" aria-label="Filter users">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setParam('status', f.id)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                filter === f.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {f.label} <span className="ml-1 tabular-nums text-muted-foreground">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-72">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input value={q} onChange={(e) => setParam('q', e.target.value)} placeholder="Search name or email" className="h-9 pl-8 text-sm" aria-label="Search users" />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">User</TableHead>
              <TableHead className="text-xs">Role</TableHead>
              <TableHead className="text-xs">Status</TableHead>
              <TableHead className="text-xs hidden md:table-cell">Joined</TableHead>
              <TableHead className="text-xs text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={5} className="py-12 text-center"><Loader2 className="h-5 w-5 animate-spin mx-auto text-muted-foreground" /></TableCell></TableRow>
            ) : isError ? (
              <TableRow><TableCell colSpan={5} className="py-12 text-center text-sm text-destructive">Could not load users. Try Refresh.</TableCell></TableRow>
            ) : visible.length === 0 ? (
              <TableRow><TableCell colSpan={5} className="py-12 text-center text-sm text-muted-foreground">No users match.</TableCell></TableRow>
            ) : visible.map((u) => {
              const allowed = canModerate(actor, u);
              const wantsAdmin = u.status === 'pending' && u.requested_role === 'admin';
              return (
                <TableRow key={u.id}>
                  <TableCell>
                    <div className="text-sm font-medium">{u.username}</div>
                    <div className="text-xs text-muted-foreground">{u.email ?? '—'}</div>
                    {wantsAdmin && <div className="mt-1 text-[10px] font-medium text-warning">Requested admin access</div>}
                  </TableCell>
                  <TableCell><RoleBadge role={u.role} /></TableCell>
                  <TableCell><StatusBadge user={u} /></TableCell>
                  <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{new Date(u.created_at).toLocaleDateString()}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {u.status === 'pending' && allowed && (
                        <Button size="sm" className="h-7 text-xs gap-1" disabled={busy}
                          onClick={() => statusMutation.mutate({ user: u, status: 'approved' })}>
                          <CheckCircle className="h-3 w-3" /> Approve
                        </Button>
                      )}
                      {isRestricted(u.status) && allowed && (
                        <Button size="sm" variant="outline" className="h-7 text-xs gap-1" disabled={busy}
                          onClick={() => statusMutation.mutate({ user: u, status: 'approved' })}>
                          <RotateCcw className="h-3 w-3" /> Restore
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon" variant="ghost" className="h-7 w-7" disabled={!allowed} aria-label={`Actions for ${u.username}`}>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          {wantsAdmin && isAdmin && (
                            <DropdownMenuItem onClick={() => statusMutation.mutate({ user: u, status: 'approved', promoteTo: 'admin' })}>
                              <ShieldAlert className="h-3.5 w-3.5 mr-2" /> Approve as admin
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => openEdit(u)}><Pencil className="h-3.5 w-3.5 mr-2" /> Edit</DropdownMenuItem>
                          {u.status !== 'temporarily_banned' && (
                            <DropdownMenuItem onClick={() => setDialog({ type: 'ban', user: u })}><Ban className="h-3.5 w-3.5 mr-2" /> Temporarily ban</DropdownMenuItem>
                          )}
                          {u.status !== 'blocked' && (
                            <DropdownMenuItem onClick={() => setDialog({ type: 'block', user: u })}><XCircle className="h-3.5 w-3.5 mr-2" /> Block</DropdownMenuItem>
                          )}
                          {isAdmin && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDialog({ type: 'delete', user: u })}>
                                <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete account
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Ban */}
      <Dialog open={dialog?.type === 'ban'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Temporarily ban {dialog?.user.username}</DialogTitle>
            <DialogDescription>They can't sign in until the ban ends.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <Input type="number" min={1} max={365} value={banDays} onChange={(e) => setBanDays(e.target.value)} className="w-24" aria-label="Ban length in days" />
            <span className="text-sm text-muted-foreground">days</span>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => {
              if (!dialog) return;
              const days = Math.min(Math.max(parseInt(banDays) || 7, 1), 365);
              statusMutation.mutate({ user: dialog.user, status: 'temporarily_banned', banUntil: new Date(Date.now() + days * 86400000).toISOString() });
            }}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Ban
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Block */}
      <Dialog open={dialog?.type === 'block'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Block {dialog?.user.username}?</DialogTitle>
            <DialogDescription>They won't be able to sign in until restored.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => dialog && statusMutation.mutate({ user: dialog.user, status: 'blocked' })}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Block
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <Dialog open={dialog?.type === 'delete'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete {dialog?.user.username}?</DialogTitle>
            <DialogDescription>This permanently removes the account and all of its data. It can't be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => dialog && deleteMutation.mutate(dialog.user)}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit */}
      <Dialog open={dialog?.type === 'edit'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {dialog?.user.username}</DialogTitle>
            <DialogDescription>{dialog?.user.email}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {isAdmin && (
              <div className="space-y-1.5">
                <Label htmlFor="edit-username">Username</Label>
                <Input id="edit-username" value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={edit.status} onValueChange={(v) => setEdit({ ...edit, status: v })}>
                <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="blocked">Blocked</SelectItem>
                  {dialog?.user.status === 'temporarily_banned' && <SelectItem value="temporarily_banned">Banned</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={edit.role} onValueChange={(v) => setEdit({ ...edit, role: v as StaffRole })} disabled={!isAdmin}>
                <SelectTrigger aria-label="Role"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">User</SelectItem>
                  <SelectItem value="moderator">Moderator</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
              {!isAdmin && <p className="text-[11px] text-muted-foreground">Only admins can change roles or promote users.</p>}
            </div>
            {isAdmin && (
              <div className="space-y-1.5">
                <Label htmlFor="edit-password">New password</Label>
                <Input id="edit-password" type="password" autoComplete="new-password" placeholder="Leave empty to keep current"
                  value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button disabled={busy} onClick={() => dialog && editMutation.mutate({ user: dialog.user, form: edit })}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
