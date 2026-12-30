import type { MetadataRoute } from 'next';

/** Lets the shop put the diary on the tablet's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Slate', short_name: 'Slate', start_url: '/diary', display: 'standalone', background_color: '#f4f2ef', theme_color: '#f4f2ef',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
