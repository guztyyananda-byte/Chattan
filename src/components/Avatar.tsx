import { useState } from 'react';
import { getAvatarColorClass, getInitials } from '../utils/chatLogic';

interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  seed?: string | number;
  size?: 'sm' | 'md' | 'lg';
  online?: boolean;
  pulseRing?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-9 w-9 text-xs',
  lg: 'h-11 w-11 text-sm',
};

export function Avatar({ name, avatarUrl, seed, size = 'md', online, pulseRing = false }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(avatarUrl) && !imgFailed;
  const sizeClass = SIZE_CLASSES[size];
  const colorClass = getAvatarColorClass(seed ?? name);
  const showPulseRing = Boolean(online && pulseRing);

  return (
    <div className="relative inline-flex shrink-0">
      {showPulseRing && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[3px] rounded-full ring-2 ring-emerald-500/40 dark:ring-emerald-400/45 animate-avatar-online-ring"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-[2px] rounded-full border border-emerald-500/55 dark:border-emerald-400/60"
          />
        </>
      )}
      {showImage ? (
        <img
          src={avatarUrl!}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`relative ${sizeClass} rounded-full object-cover border border-slate-200 dark:border-slate-700`}
        />
      ) : (
        <div
          aria-hidden="true"
          className={`relative ${sizeClass} ${colorClass} rounded-full flex items-center justify-center font-semibold tracking-tight select-none`}
        >
          {getInitials(name)}
        </div>
      )}
      {typeof online === 'boolean' && (
        <span
          aria-label={online ? 'Online' : 'Offline'}
          title={online ? 'Online' : 'Offline'}
          className={`absolute z-10 -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-slate-900 transition-colors duration-200 ${
            online ? 'bg-emerald-500 animate-presence-ping' : 'bg-slate-300 dark:bg-slate-600'
          }`}
        />
      )}
    </div>
  );
}
