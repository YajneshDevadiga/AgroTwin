import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import { authService, farmService } from '@/services/api';
import { useAppStore } from '@/stores/useAppStore';

const HomePage = lazy(() =>
  import('@/pages/Home/HomePage').then((m) => ({ default: m.HomePage })),
);
const LoginPage = lazy(() =>
  import('@/pages/Authentication/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const DashboardPage = lazy(() =>
  import('@/pages/Dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const FarmInputsPage = lazy(() =>
  import('@/pages/FarmInputs/FarmInputsPage').then((m) => ({ default: m.FarmInputsPage })),
);
const WeatherCenterPage = lazy(() =>
  import('@/pages/WeatherCenter/WeatherCenterPage').then((m) => ({
    default: m.WeatherCenterPage,
  })),
);
const DiseaseDetectionPage = lazy(() =>
  import('@/pages/DiseaseDetection/DiseaseDetectionPage').then((m) => ({
    default: m.DiseaseDetectionPage,
  })),
);
const DigitalTwinPage = lazy(() =>
  import('@/pages/DigitalTwin/DigitalTwinPage').then((m) => ({
    default: m.DigitalTwinPage,
  })),
);
const YieldIntelligencePage = lazy(() =>
  import('@/pages/YieldIntelligence/YieldIntelligencePage').then((m) => ({
    default: m.YieldIntelligencePage,
  })),
);
const ScenarioLabPage = lazy(() =>
  import('@/pages/ScenarioLab/ScenarioLabPage').then((m) => ({
    default: m.ScenarioLabPage,
  })),
);
const MyFarmsPage = lazy(() =>
  import('@/pages/MyFarms/MyFarmsPage').then((m) => ({ default: m.MyFarmsPage })),
);
const AssistantPage = lazy(() =>
  import('@/pages/Assistant/AssistantPage').then((m) => ({ default: m.AssistantPage })),
);
const ReportsPage = lazy(() =>
  import('@/pages/Reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const NotificationsPage = lazy(() =>
  import('@/pages/Settings/SupportPages').then((m) => ({ default: m.NotificationsPage })),
);
const ProfilePage = lazy(() =>
  import('@/pages/Settings/SupportPages').then((m) => ({ default: m.ProfilePage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/Settings/SupportPages').then((m) => ({ default: m.SettingsPage })),
);
const CropLibraryPage = lazy(() =>
  import('@/pages/Settings/SupportPages').then((m) => ({ default: m.CropLibraryPage })),
);
const HelpCenterPage = lazy(() =>
  import('@/pages/Settings/SupportPages').then((m) => ({ default: m.HelpCenterPage })),
);
const LegalPage = lazy(() =>
  import('@/pages/Settings/SupportPages').then((m) => ({ default: m.LegalPage })),
);
const ErrorStatePage = lazy(() =>
  import('@/pages/Settings/SupportPages').then((m) => ({ default: m.ErrorStatePage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const BackendSessionBootstrap: React.FC = () => {
  const setUser = useAppStore((s) => s.setUser);
  const setAuthChecked = useAppStore((s) => s.setAuthChecked);
  const addOrUpdateFarm = useAppStore((s) => s.addOrUpdateFarm);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await authService.me();
        if (!active) return;
        setUser(me.user);
        const serverFarms = await farmService.list();
        if (!active) return;
        for (const farm of serverFarms) {
          addOrUpdateFarm({ ...farm, isDemonstration: false });
        }
      } catch {
        // Clear stale local state when no active cookie session exists.
        if (active) setUser(null);
      } finally {
        if (active) setAuthChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [setUser, setAuthChecked, addOrUpdateFarm]);

  return null;
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <BackendSessionBootstrap />
      <MotionConfig reducedMotion="user">
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-[#14251B] font-manrope text-sm text-[#FEFAE0]">
                Loading AgroTwin Workspace...
              </div>
            }
          >
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <HomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/home"
                element={
                  <ProtectedRoute>
                    <HomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/farm-inputs"
                element={
                  <ProtectedRoute>
                    <FarmInputsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/weather"
                element={
                  <ProtectedRoute>
                    <WeatherCenterPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/disease-detection"
                element={
                  <ProtectedRoute>
                    <DiseaseDetectionPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/digital-twin"
                element={
                  <ProtectedRoute>
                    <DigitalTwinPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/yield"
                element={
                  <ProtectedRoute>
                    <YieldIntelligencePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/scenario-lab"
                element={
                  <ProtectedRoute>
                    <ScenarioLabPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/my-farms"
                element={
                  <ProtectedRoute>
                    <MyFarmsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/assistant"
                element={
                  <ProtectedRoute>
                    <AssistantPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute>
                    <ReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/notifications"
                element={
                  <ProtectedRoute>
                    <NotificationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/crop-library"
                element={
                  <ProtectedRoute>
                    <CropLibraryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/help"
                element={
                  <ProtectedRoute>
                    <HelpCenterPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/privacy" element={<LegalPage kind="privacy" />} />
              <Route path="/terms" element={<LegalPage kind="terms" />} />
              <Route path="/500" element={<ErrorStatePage code="500" />} />
              <Route path="*" element={<ErrorStatePage code="404" />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </MotionConfig>
    </QueryClientProvider>
  );
};

export default App;
