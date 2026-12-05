import React from 'react';

interface MeridianLogoProps {
  compact?: boolean;
}

export const MeridianLogo: React.FC<MeridianLogoProps> = ({ compact = false }) => {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <img
        src="/src/assets/images/meridian_logo_mark_1796444882731.jpg"
        alt="Meridian AI emblem"
        referrerPolicy="no-referrer"
        className="w-7 h-7 rounded-md object-cover border border-white/10"
      />
      {!compact && (
        <span className="font-display font-semibold tracking-tight text-lg text-zinc-100">
          Meridian AI
        </span>
      )}
    </span>
  );
};
