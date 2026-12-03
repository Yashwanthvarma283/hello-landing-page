import { Coins } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useUser } from '@/lib/user-context';
import { useCoinBalance } from '@/lib/coins';

export default function CoinBadge({ className = '' }: { className?: string }) {
  const { authUser } = useUser();
  const { balance } = useCoinBalance(authUser?.id);
  const navigate = useNavigate();
  if (!authUser) return null;
  return (
    <button
      data-coin-badge
      onClick={() => navigate('/store')}
      className={`inline-flex items-center gap-1 sm:gap-1.5 h-8 px-2 sm:px-2.5 rounded-md shrink-0 border border-border bg-secondary/60 hover:bg-secondary text-[12px] font-medium transition-colors ${className}`}
      title="Coin balance — open store"
      aria-label={`Coins: ${balance.balance.toLocaleString()}`}
    >
      <Coins className="h-3.5 w-3.5 text-amber-500" />
      <span className="tabular-nums">{balance.balance.toLocaleString()}</span>
    </button>
  );
}
