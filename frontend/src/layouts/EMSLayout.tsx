import { useState, useEffect, createContext, useContext, useMemo, useCallback } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { EMSSidebar } from '../components/navigation/EMSSidebar';
import { EMSHeader } from '../components/navigation/EMSHeader';
import { usePreview } from '../context/PreviewContext';
import { useAuth } from '../hooks/useAuth';
import { useWebSocket } from '../context/WebSocketContext';
import { useUserSettings } from '../features/settings/hooks/useUserSettings';
import {
  dashboardService,
  ClientAccessError,
  NoSiteError,
  NoBessError,
} from '../features/dashboard/dashboard.service';
import type { DashboardContext } from '../features/dashboard/dashboard.types';

export interface EMSContextType {
  ctx: DashboardContext | null;
  ctxLoading: boolean;
  ctxError: { type: 'empty' | 'error'; message: string } | null;
  retryContext: () => void;
}

export const EMSContext = createContext<EMSContextType | undefined>(undefined);

export function useEMS(): EMSContextType {
  const context = useContext(EMSContext);
  if (!context) {
    throw new Error('useEMS must be used within an EMSLayout');
  }
  return context;
}

export function EMSLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { isPreviewing, previewClientId, previewClientName, exitPreview } = usePreview();
  const { role } = useAuth();
  const { subscribeToSite, unsubscribeFromSite, isConnected } = useWebSocket();
  const { setActiveSiteTimezone, setActiveClientId } = useUserSettings();
  const navigate = useNavigate();

  const [ctx, setCtx] = useState<DashboardContext | null>(null);
  const [ctxLoading, setCtxLoading] = useState(true);
  const [ctxError, setCtxError] = useState<{ type: 'empty' | 'error'; message: string } | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const toggleSidebar = () => setIsSidebarOpen(!isSidebarOpen);
  const closeSidebar = () => setIsSidebarOpen(false);

  const handleExitPreview = () => {
    exitPreview();
    navigate('/admin/clients', { replace: true });
  };

  const retryContext = useCallback(() => {
    setRetryCounter(c => c + 1);
  }, []);

  // Authoritative Context Resolution for all EMS subpages
  useEffect(() => {
    let cancelled = false;

    // Immediately clear previous client context on client or preview switch to prevent stale display
    setCtx(null);
    setCtxLoading(true);
    setCtxError(null);

    async function loadContext() {
      try {
        let resolved: DashboardContext;
        if (role === 'ADMIN' && isPreviewing && previewClientId) {
          resolved = await dashboardService.resolvePreviewContext(previewClientId);
        } else {
          resolved = await dashboardService.resolveClientContext();
        }

        if (!cancelled) {
          setCtx(resolved);
        }
      } catch (err: any) {
        if (!cancelled) {
          if (
            err instanceof ClientAccessError ||
            err instanceof NoSiteError ||
            err instanceof NoBessError
          ) {
            setCtxError({ type: 'empty', message: err.message });
          } else {
            setCtxError({ type: 'error', message: err.message || 'Failed to load context.' });
          }
          setCtx(null);
        }
      } finally {
        if (!cancelled) {
          setCtxLoading(false);
        }
      }
    }

    loadContext();

    return () => {
      cancelled = true;
    };
  }, [role, isPreviewing, previewClientId, retryCounter]);

  // Synchronize active site timezone and client context with UserSettingsContext
  useEffect(() => {
    if (ctx?.site?.timezone) {
      setActiveSiteTimezone(ctx.site.timezone);
    }
    if (ctx?.client?.id && setActiveClientId) {
      setActiveClientId(ctx.client.id);
    }
  }, [ctx?.site?.timezone, ctx?.client?.id, setActiveSiteTimezone, setActiveClientId]);

  // Maintain continuous authorized site alarm subscription across all EMS subpages
  useEffect(() => {
    const siteId = ctx?.site?.id;
    if (siteId && isConnected) {
      subscribeToSite(siteId);
      return () => {
        unsubscribeFromSite(siteId);
      };
    }
  }, [ctx?.site?.id, isConnected, subscribeToSite, unsubscribeFromSite]);

  const contextValue = useMemo<EMSContextType>(() => ({
    ctx,
    ctxLoading,
    ctxError,
    retryContext,
  }), [ctx, ctxLoading, ctxError, retryContext]);

  return (
    <EMSContext.Provider value={contextValue}>
      <div className="flex h-screen overflow-hidden bg-surface-subtle font-sans">
        <EMSSidebar isOpen={isSidebarOpen} closeSidebar={closeSidebar} />
        <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
          {isPreviewing && (
            <div className="bg-indigo-600 text-white px-4 py-2 flex items-center justify-between shadow-md z-50">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm tracking-wide bg-indigo-800 px-2 py-0.5 rounded text-indigo-100">ADMIN PREVIEW</span>
                <span className="text-sm font-medium">Viewing: {previewClientName}</span>
              </div>
              <button
                onClick={handleExitPreview}
                className="text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white px-3 py-1 rounded transition-colors duration-150 ease-out focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
              >
                Exit Preview
              </button>
            </div>
          )}
          <EMSHeader toggleSidebar={toggleSidebar} />
          <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 relative">
            <Outlet context={contextValue} />
          </main>
        </div>
      </div>
    </EMSContext.Provider>
  );
}
