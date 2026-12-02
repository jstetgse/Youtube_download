import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Media Downloader',
  description: '유튜브 영상 정보를 조회하고 미디어 파일을 변환하세요.',
};

const theme = "try{const t=localStorage.getItem('media-theme');document.documentElement.dataset.theme=t==='light'||t==='dark'?t:'system'}catch{}";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="ko" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: theme }} /></head><body>{children}</body></html>;
}
