import SettingsPanel from '@/components/SettingsPanel';
import Lettering from '@/components/ui/Lettering';
import title from '@/components/ui/titles/settings.json';
import { pageMetadata } from '@/lib/pageMetadata';

export const metadata = pageMetadata({
  title: 'Settings | Dhruv Mishra',
  description: 'Appearance, accessibility, sound, sticker, and voice preferences for Dhruv Mishra\'s portfolio.',
  path: '/settings',
  index: false,
});

export default function SettingsPage() {
  return <SettingsPanel title={<Lettering title={title} />} />;
}