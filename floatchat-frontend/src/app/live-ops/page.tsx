'use client';

import dynamic from 'next/dynamic';

// The globe needs WebGL / window, so it only renders in the browser
const GlobeViz = dynamic(() => import('@/components/GlobeViz'), {
  ssr: false,
  loading: () => (
    <div className="h-screen w-full bg-black flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cyan-500" />
        <p className="font-mono text-cyan-500 text-sm">INITIALIZING GLOBE...</p>
      </div>
    </div>
  ),
});

export default function LiveOpsPage() {
  return <GlobeViz />;
}
