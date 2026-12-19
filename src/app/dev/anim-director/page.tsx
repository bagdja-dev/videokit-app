import type { Metadata } from 'next';
import RequireAuth from '@/components/RequireAuth';
import DirectorLab from './DirectorLab';

export const metadata: Metadata = { title: 'Anim Director Lab', robots: { index: false } };

// Lab F2c Studio Animasi (plan/videokit/animation-studio/execution-plan.md): ide → naskah → storyboard → suara
// sementara → rekam beat → VC → pratinjau → render, tanpa UI editor. Halaman internal.
export default function AnimDirectorPage() {
  return (
    <RequireAuth>
      <DirectorLab />
    </RequireAuth>
  );
}
