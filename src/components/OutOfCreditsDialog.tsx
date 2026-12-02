import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { OUT_OF_CREDITS_EVENT } from '@/lib/ai-credits';

/** Opens whenever an AI feature is refused because the user has no AI credits left. */
export default function OutOfCreditsDialog() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OUT_OF_CREDITS_EVENT, show);
    return () => window.removeEventListener(OUT_OF_CREDITS_EVENT, show);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <Sparkles className="h-6 w-6 text-primary" />
          </div>
          <DialogTitle className="text-center">Out of AI credits</DialogTitle>
          <DialogDescription className="text-center">
            You've used all your AI credits. Buy a credit pack in the Store with your coins to keep using AI features.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:justify-center gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Not now</Button>
          <Button onClick={() => { setOpen(false); navigate('/store?tab=ai-credits'); }}>
            Get AI credits
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
