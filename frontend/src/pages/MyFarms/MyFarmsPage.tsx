import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  FileBarChart2,
  Layers,
  MapPin,
  Plus,
  Sprout,
  Trash2,
} from 'lucide-react';
import { GuestRestrictionPrompt } from '@/components/common/GuestRestrictionPrompt';
import { DashboardTopNav } from '@/components/navigation/DashboardTopNav';
import { FloatingVerticalToolbar } from '@/components/navigation/FloatingVerticalToolbar';
import { farmService } from '@/services/api';
import { useAppStore } from '@/stores/useAppStore';
import { resolvePublicAsset } from '@/utils/assets';

const CROP_IMAGES: Record<'rice' | 'wheat' | 'maize', string> = {
  rice: resolvePublicAsset('/assets/photographs/crop-rice.jpg'),
  wheat: resolvePublicAsset('/assets/photographs/crop-wheat.jpg'),
  maize: resolvePublicAsset('/assets/photographs/crop-maize.jpg'),
};

export const MyFarmsPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { farms, activeFarmId, setActiveFarmId, deleteFarm, user } = useAppStore();
  const isGuestUser = !user;
  const [guestPromptVisible, setGuestPromptVisible] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#0F1413] text-[#FAF9F6]">
      <img
        src={resolvePublicAsset('/assets/photographs/hero-golden-wheat.jpg')}
        alt="Agricultural fields backdrop"
        className="fixed inset-0 h-full w-full object-cover"
      />
      <div
        className="fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 15, 14, 0.58) 0%, rgba(20, 37, 27, 0.78) 50%, rgba(9, 12, 11, 0.90) 100%)',
        }}
        aria-hidden="true"
      />

      <div className="relative z-10">
        <DashboardTopNav />
        <FloatingVerticalToolbar />

        <main className="mx-auto max-w-[1480px] px-4 pt-6 pb-14 sm:px-6 lg:pl-20 lg:pr-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D4A373]">
                {t('myFarms.eyebrow')}
              </p>
              <h1 className="font-serif-editorial mt-1 text-3xl sm:text-4xl text-[#FEFAE0]">
                {t('myFarms.title')}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => {
                if (isGuestUser) {
                  setGuestPromptVisible(true);
                  return;
                }
                navigate('/farm-inputs');
              }}
              className="agro-gold-glow inline-flex items-center gap-2 rounded-full bg-[#D4A373] px-5 py-2.5 text-xs font-bold text-[#14251B] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {t('myFarms.addFarm')}
            </button>
          </div>

          {(isGuestUser || guestPromptVisible) && (
            <div className="mt-5">
              <GuestRestrictionPrompt featureName="Create & Manage Farms" />
            </div>
          )}

          {farms.length === 0 ? (
            <div className="agro-glass-dark mt-8 rounded-[30px] p-12 text-center">
              <Sprout className="mx-auto h-10 w-10 text-[#D4A373]" />
              <h2 className="font-serif-editorial mt-3 text-2xl text-[#FEFAE0]">
                No Saved Farms Yet
              </h2>
              <p className="mt-2 text-xs text-[#FEFAE0]/75">
                Configure your first field using the 7-input Farm Configurator.
              </p>
              <Link
                to="/farm-inputs"
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#2F7A57] px-6 py-2.5 text-xs font-semibold text-[#FEFAE0]"
              >
                <Plus className="h-4 w-4" />
                Create First Farm
              </Link>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
              {farms.map((farm) => {
                const isActive = farm.id === activeFarmId;
                return (
                  <article
                    key={farm.id}
                    className={`agro-glass-dark overflow-hidden rounded-[28px] border transition-transform hover:-translate-y-0.5 ${
                      isActive ? 'border-[#D4A373]' : 'border-[#FEFAE0]/15'
                    }`}
                  >
                    <div className="relative h-44">
                      <img
                        src={CROP_IMAGES[farm.cropType]}
                        alt={`${farm.cropType} crop`}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#14251B] via-transparent to-transparent" />
                      <div className="absolute top-3 left-3 flex gap-2">
                        <span className="rounded-full bg-[#161E1B]/88 px-3 py-1 text-[11px] font-semibold capitalize text-[#FEFAE0]">
                          {farm.cropType}
                        </span>
                        {farm.isDemonstration && (
                          <span className="rounded-full bg-[#D4A373] px-2.5 py-1 text-[10px] font-bold text-[#14251B]">
                            Demo
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-5">
                      <h2 className="font-serif-editorial text-2xl text-[#FEFAE0]">
                        {farm.name}
                      </h2>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-[#FEFAE0]/75">
                        <MapPin className="h-3.5 w-3.5 text-[#D4A373]" />
                        {farm.location.label} · {farm.landArea.value} {farm.landArea.unit}
                      </p>
                      <p className="mt-2 text-[11px] text-[#9EB8AA]">
                        Soil: <span className="capitalize">{farm.soilType}</span> · Irrigation:{' '}
                        <span className="capitalize">{farm.irrigationMethod.replace(/_/g, ' ')}</span>
                      </p>

                      <div className="mt-5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveFarmId(farm.id);
                            navigate('/digital-twin');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#2F7A57] px-4 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C] cursor-pointer"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          Open Digital Twin
                        </button>
                        <Link
                          to="/reports"
                          onClick={() => setActiveFarmId(farm.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#FEFAE0]/20 px-3.5 py-2 text-xs font-semibold text-[#FEFAE0] hover:bg-[#23312C]"
                        >
                          <FileBarChart2 className="h-3.5 w-3.5 text-[#D4A373]" />
                          Reports
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            if (isGuestUser) {
                              setGuestPromptVisible(true);
                              return;
                            }
                            setPendingDeleteId(farm.id);
                          }}
                          aria-label={`Delete ${farm.name}`}
                          className="ml-auto rounded-full border border-red-400/30 p-2 text-red-200 hover:bg-red-950/60 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {pendingDeleteId && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
              <div className="agro-cream-panel max-w-sm rounded-3xl p-6">
                <h3 className="font-serif-editorial text-2xl text-[#14251B]">
                  Delete Farm Record?
                </h3>
                <p className="mt-2 text-xs text-[#202C24]/80">
                  This removes the farm configuration from your workspace list.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteId(null)}
                    className="rounded-full border border-[#344E41]/25 px-4 py-2 text-xs font-semibold text-[#344E41] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const targetId = pendingDeleteId;
                      deleteFarm(targetId);
                      setPendingDeleteId(null);
                      if (
                        useAppStore.getState().user &&
                        !targetId.startsWith('demo-') &&
                        !targetId.startsWith('farm-')
                      ) {
                        try {
                          await farmService.remove(targetId);
                        } catch {
                          // Local delete already applied.
                        }
                      }
                    }}
                    className="rounded-full bg-red-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
