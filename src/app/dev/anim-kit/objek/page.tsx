import type { Metadata } from 'next';
import RequireAuth from '@/components/RequireAuth';
import ObjectTemplateDesigner from '../ObjectTemplateDesigner';

export const metadata: Metadata = { title: 'Desainer Objek 3D', robots: { index: false } };

export default function ObjectTemplatePage() {
  return (
    <RequireAuth>
      <main className="vk-container">
        <h1>Galeri Kit Animasi</h1>
        <ObjectTemplateDesigner />
      </main>
    </RequireAuth>
  );
}
