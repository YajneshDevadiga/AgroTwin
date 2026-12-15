import React from 'react';
import type { SupportedCrop } from '@/types/agrotwin';
import { resolvePublicAsset } from '@/utils/assets';

export const CROP_BLOCK_WEBP: Record<SupportedCrop, string> = {
  rice: resolvePublicAsset('/assets/crop-blocks/rice-farm.webp'),
  wheat: resolvePublicAsset('/assets/crop-blocks/wheat-farm.webp'),
  maize: resolvePublicAsset('/assets/crop-blocks/maize-farm.webp'),
};

interface Props {
  children: React.ReactNode;
  crop?: SupportedCrop;
  fallback?: React.ReactNode;
}

interface State {
  hasError: boolean;
}

export class WebGLFallbackBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      const crop = this.props.crop ?? 'wheat';
      return (
        this.props.fallback ?? (
          <div className="relative flex h-full w-full flex-col items-center justify-end overflow-hidden rounded-2xl bg-[#0F1413]">
            <img
              src={CROP_BLOCK_WEBP[crop]}
              alt={`${crop} digital twin static preview`}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="relative z-10 m-3 rounded-xl bg-[#151D1A]/90 px-4 py-2 text-center text-[#FEFAE0] backdrop-blur-md border border-[#D4A373]/35">
              <p className="font-manrope text-xs font-bold text-[#D4A373]">
                WebGL Unavailable — Showing Approved {crop.toUpperCase()} Preview
              </p>
            </div>
          </div>
        )
      );
    }
    return this.props.children;
  }
}
