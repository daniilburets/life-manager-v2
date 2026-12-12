import { useState } from 'react';
import { Gift } from 'lucide-react';

export function RewardImage({ src, alt, className = '' }: { src?: string | null; alt: string; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <div className={'flex min-w-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-muted ' + className}>
      {src && failedSrc !== src
        ? <img src={src} alt={alt} className="block h-full w-full object-contain" onError={() => setFailedSrc(src)} />
        : <Gift className="text-ink-muted" size={28} aria-hidden="true" />}
    </div>
  );
}
