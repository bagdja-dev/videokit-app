import type { Metadata } from 'next';
import RequireAuth from '@/components/RequireAuth';
import AnimLab from './AnimLab';

export const metadata: Metadata = { title: 'Anim Lab', robots: { index: false } };

// PoC Fase F0 Studio Animasi (plan/videokit/animation-studio/execution-plan.md). Halaman internal.
export default function AnimLabPage() {
  return (
    <RequireAuth>
      <AnimLab />
    </RequireAuth>
  );
}
