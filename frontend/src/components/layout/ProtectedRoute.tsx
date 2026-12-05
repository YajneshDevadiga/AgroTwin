import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAppStore } from '@/stores/useAppStore';

interface ProtectedRouteProps {
  children: React.ReactNode;
  enforceAuth?: boolean;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  enforceAuth = import.meta.env.VITE_REQUIRE_AUTH !== 'false',
}) => {
  const user = useAppStore((state) => state.user);
  const isGuest = useAppStore((state) => state.isGuest);
  const authChecked = useAppStore((state) => state.authChecked);
  const location = useLocation();

  if (enforceAuth && !authChecked && !isGuest) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F1413] font-manrope text-sm text-[#FEFAE0]">
        Verifying AgroTwin session...
      </div>
    );
  }

  if (enforceAuth && !user && !isGuest) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
};
