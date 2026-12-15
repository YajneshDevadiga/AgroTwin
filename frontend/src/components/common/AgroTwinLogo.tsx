import React from 'react';
import { resolvePublicAsset } from '@/utils/assets';

interface AgroTwinLogoProps {
  className?: string;
  showWordmark?: boolean;
  tone?: 'dark' | 'light' | 'mono';
  variant?: 'horizontal' | 'vertical' | 'symbol';
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Official AgroTwin brand lockup rendering the uploaded organic + wireframe
 * digital-twin leaf emblem and AgroTwin typography across all pages.
 */
export const AgroTwinLogo: React.FC<AgroTwinLogoProps> = ({
  className = '',
  showWordmark = true,
  tone = 'dark',
  variant = 'horizontal',
  size = 'md',
}) => {
  const isMono = tone === 'mono';
  const agroText = isMono ? 'text-[#202C24]' : tone === 'dark' ? 'text-[#14251B]' : 'text-[#FEFAE0]';
  const twinText = isMono ? 'text-[#202C24]' : 'text-[#D4A373]';

  const imgHeight =
    size === 'lg' ? 'h-12 w-auto' : size === 'sm' ? 'h-7 w-auto' : 'h-9.5 w-auto';
  const textSize =
    size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-base' : 'text-[1.35rem]';

  if (variant === 'vertical' && tone === 'light') {
    return (
      <span className={`inline-flex flex-col items-center select-none ${className}`}>
        <img
          src={resolvePublicAsset('/assets/brand/agrotwin-logo-full.png')}
          alt="AgroTwin — Your Land. Your Digital Twin. Your Future."
          className={size === 'lg' ? 'h-24 w-auto' : 'h-16 w-auto'}
        />
      </span>
    );
  }

  const symbolEl = (
    <span
      className={`inline-flex items-center justify-center rounded-xl ${
        tone === 'dark'
          ? 'bg-[#0F1413] px-1.5 py-1 shadow-sm'
          : 'px-0.5'
      }`}
    >
      <img
        src={resolvePublicAsset('/assets/brand/logo-symbol.png')}
        alt={showWordmark ? '' : 'AgroTwin'}
        aria-hidden={showWordmark}
        className={`${imgHeight} object-contain ${isMono ? 'grayscale contrast-125' : ''}`}
      />
    </span>
  );

  if (variant === 'symbol' || !showWordmark) {
    return <span className={`inline-flex items-center select-none ${className}`}>{symbolEl}</span>;
  }

  return (
    <span
      className={`inline-flex ${
        variant === 'vertical' ? 'flex-col items-center gap-1.5 text-center' : 'items-center gap-2.5'
      } select-none ${className}`}
    >
      {symbolEl}
      <span className={`font-manrope font-extrabold ${textSize} tracking-[-0.02em] leading-none`}>
        <span className={agroText}>Agro</span>
        <span className={twinText}>Twin</span>
      </span>
    </span>
  );
};
