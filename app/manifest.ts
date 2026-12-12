import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'سيدرا للتنمية الزراعية',
    short_name: 'سيدرا',
    description: 'نظام إدارة متجر المبيدات والأسمدة والتقاوي',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    dir: 'rtl',
    lang: 'ar',
    background_color: '#f5f0e1',
    theme_color: '#14452f',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
