import { Navigate, NavLink, Outlet } from 'react-router-dom';
import {
  LayoutDashboard, Users, MessageSquare, Coins, KeyRound, BarChart3, Sparkles, Bot, Loader2, Shield, Lock,
} from 'lucide-react';
import { useUser } from '@/lib/user-context';
import { cn } from '@/lib/utils';

interface NavItem { to: string; label: string; icon: typeof Users; adminOnly?: boolean; end?: boolean }

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Manage',
    items: [
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/admin/users', label: 'Users', icon: Users },
      { to: '/admin/issues', label: 'Support issues', icon: MessageSquare },
      { to: '/admin/coins', label: 'Coins & store', icon: Coins },
    ],
  },
  {
    section: 'AI',
    items: [
      { to: '/admin/ai/usage', label: 'AI usage', icon: BarChart3, adminOnly: true },
      { to: '/admin/ai/credits', label: 'AI credits', icon: Sparkles, adminOnly: true },
      { to: '/admin/ai/keys', label: 'API keys', icon: KeyRound, adminOnly: true },
      { to: '/admin/agent', label: 'AI agent', icon: Bot, adminOnly: true },
    ],
  },
];

export default function AdminLayout() {
  const { authUser, isAdmin, isModerator, loading } = useUser();

  if (loading) {
    return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!authUser || (!isAdmin && !isModerator)) return <Navigate to="/admin-login" replace />;

  const visible = NAV.map((g) => ({ ...g, items: g.items.filter((i) => isAdmin || !i.adminOnly) })).filter((g) => g.items.length);

  return (
    <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
      <aside className="lg:w-56 shrink-0">
        <div className="hidden lg:flex items-center gap-2 mb-5 px-2">
          <Shield className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">{isAdmin ? 'Administrator' : 'Moderator'}</span>
        </div>
        <nav aria-label="Admin sections" className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible -mx-1 px-1 pb-1 lg:pb-0">
          {visible.map((group) => (
            <div key={group.section} className="flex lg:flex-col gap-1 lg:mb-4">
              <p className="hidden lg:block px-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.section}
              </p>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => cn(
                    'flex items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors',
                    isActive ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                  )}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        {!isAdmin && (
          <p className="hidden lg:flex items-start gap-1.5 mt-2 px-2 text-[11px] leading-relaxed text-muted-foreground">
            <Lock className="h-3 w-3 mt-0.5 shrink-0" />
            Moderators can approve, ban and manage coins. Only admins can change roles.
          </p>
        )}
      </aside>
      <section className="flex-1 min-w-0">
        <Outlet />
      </section>
    </div>
  );
}

/** Wraps an admin-only page so moderators see a clear notice instead of errors. */
export function AdminOnly({ children }: { children: React.ReactNode }) {
  const { isAdmin } = useUser();
  if (!isAdmin) {
    return (
      <div className="rounded-xl border border-dashed border-border p-10 text-center">
        <Lock className="h-6 w-6 mx-auto text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">Admins only</p>
        <p className="mt-1 text-sm text-muted-foreground">This section is limited to administrators.</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground mt-1">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, tone = 'default' }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'default' | 'warning' | 'danger' | 'success' }) {
  const toneClass = tone === 'warning' ? 'text-warning' : tone === 'danger' ? 'text-destructive' : tone === 'success' ? 'text-success' : 'text-foreground';
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('mt-1.5 text-2xl font-semibold tabular-nums tracking-tight', toneClass)}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
