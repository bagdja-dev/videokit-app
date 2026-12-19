import type { Metadata } from 'next';
import RequireAuth from '@/components/RequireAuth';
import AnimKit from './AnimKit';

export const metadata: Metadata = { title: 'Galeri Kit Animasi', robots: { index: false } };

// Galeri kit Studio Animasi F1: tokoh (generator), ekspresi, gerakan, lokasi, kamera. Halaman internal.
export default function AnimKitPage() {
  return (
    <RequireAuth>
      <AnimKit />
    </RequireAuth>
  );
}
