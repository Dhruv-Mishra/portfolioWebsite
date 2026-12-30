import { pageMetadata } from '@/lib/pageMetadata';
import { STICKER_TOTAL } from '@/lib/stickerRoster';

export const metadata = pageMetadata({
  title: "Sticker Drawer | Dhruv's Sketchbook",
  description: `A little achievement shelf: ${STICKER_TOTAL} sketchbook stickers you can earn by poking around the site. Collect them all.`,
  path: '/stickers',
  socialDescription: `${STICKER_TOTAL} hidden stickers, one sketchbook. Earn them by exploring.`,
});

export default function StickersLayout({ children }: { children: React.ReactNode }) {
  return children;
}
