import { Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useUser } from '@/lib/user-context';
import { formatCredits, useAICredits } from '@/lib/ai-credits';

export default function AICreditsBadge({ className = '' }: { className?: string }) {
  const { authUser } = useUser();
  const { data } = useAICredits(authUser?.id);
  const navigate = useNavigate();
  if (!authUser || !data) return null;
  const empty = !data.unlimited && data.balance <= 0;
  return (
    <button
      data-ai-credits-badge
      onClick={() => navigate('/store?tab=ai-credits')}
      className={`inline-flex items-center gap-1 sm:gap-1.5 h-8 px-2 sm:px-2.5 rounded-md shrink-0 border text-[12px] font-medium transition-colors ${
        empty ? 'border-destructive/40 bg-destructive/10 text-destructive' : 'border-border bg-secondary/60 hover:bg-secondary'
      } ${className}`}
      title="AI credits — open wallet"
      aria-label={data.unlimited ? 'AI credits: unlimited' : `AI credits: ${formatCredits(data.balance)}`}
    >
      <Sparkles className={`h-3.5 w-3.5 ${empty ? '' : 'text-primary'}`} />
      <span className="tabular-nums">{data.unlimited ? '∞' : formatCredits(data.balance)}</span>
    </button>
  );
}
