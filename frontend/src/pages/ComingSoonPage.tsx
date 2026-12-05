import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Sprout } from 'lucide-react';
import { FloatingPillNav } from '@/components/navigation/FloatingPillNav';

interface ComingSoonPageProps {
  title: string;
  phaseLabel: string;
  description: string;
}

export const ComingSoonPage: React.FC<ComingSoonPageProps> = ({
  title,
  phaseLabel,
  description,
}) => {
  return (
    <div className="min-h-screen bg-[#0F1413] text-[#FEFAE0]">
      <FloatingPillNav />
      <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 pt-28 pb-16 text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-[#D4A373]/35 bg-[#1B2622]/78 px-4 py-1.5 text-xs font-semibold text-[#D4A373]">
          <Sprout className="h-4 w-4" />
          {phaseLabel}
        </span>
        <h1 className="font-serif-editorial mt-5 text-4xl sm:text-5xl text-[#FEFAE0]">
          {title}
        </h1>
        <p className="mt-4 max-w-xl text-sm sm:text-base leading-relaxed text-[#FEFAE0]/75">
          {description}
        </p>
        <Link
          to="/"
          className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#2F7A57] px-6 py-3 text-sm font-semibold text-[#FEFAE0] transition-colors hover:bg-[#23312C]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Homepage
        </Link>
      </main>
    </div>
  );
};
