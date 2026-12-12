import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiSettingsTab } from '../whatsapp/ApiSettingsTab.jsx';
import { TemplatesTab } from '../whatsapp/TemplatesTab.jsx';
import { CustomMessagesTab } from '../whatsapp/CustomMessagesTab.jsx';
import { LogsTab } from '../whatsapp/LogsTab.jsx';

/** WhatsApp sections, chosen from the sidebar with ?tab=… */
const SECTIONS = {
  settings: 'API settings',
  templates: 'Message templates',
  custom: 'Custom messages',
  logs: 'Message logs'
};

export default function WhatsAppPage() {
  const [params] = useSearchParams();
  const tab = params.get('tab') in SECTIONS ? params.get('tab') : 'settings';
  const title = SECTIONS[tab];

  useEffect(() => {
    document.title = `${title} | SMMCaptain Admin`;
  }, [title]);

  return (
    <section className="wa-page">
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
        </div>
      </div>
      {tab === 'settings' && <ApiSettingsTab />}
      {tab === 'templates' && <TemplatesTab />}
      {tab === 'custom' && <CustomMessagesTab />}
      {tab === 'logs' && <LogsTab key={params.get('order') || ''} initialOrderId={params.get('order') || ''} />}
    </section>
  );
}
