import AIKeyManager from '@/components/AIKeyManager';
import { PageHeader } from './AdminLayout';

export default function AdminAIKeys() {
  return (
    <div>
      <PageHeader title="API keys" description="The primary key powers every AI feature. Errors clear automatically once a key works again." />
      <AIKeyManager />
    </div>
  );
}
