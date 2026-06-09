import { useState, useEffect, useMemo, useCallback } from 'react';
import type { Buchungen, Kunden } from '@/types/app';
import { LivingAppsService } from '@/services/livingAppsService';

export function useDashboardData() {
  const [buchungen, setBuchungen] = useState<Buchungen[]>([]);
  const [kunden, setKunden] = useState<Kunden[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchAll = useCallback(async () => {
    setError(null);
    try {
      const [buchungenData, kundenData] = await Promise.all([
        LivingAppsService.getBuchungen(),
        LivingAppsService.getKunden(),
      ]);
      setBuchungen(buchungenData);
      setKunden(kundenData);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Fehler beim Laden der Daten'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // Silent background refresh (no loading state change → no flicker)
  useEffect(() => {
    async function silentRefresh() {
      try {
        const [buchungenData, kundenData] = await Promise.all([
          LivingAppsService.getBuchungen(),
          LivingAppsService.getKunden(),
        ]);
        setBuchungen(buchungenData);
        setKunden(kundenData);
      } catch {
        // silently ignore — stale data is better than no data
      }
    }
    function handleRefresh() { void silentRefresh(); }
    window.addEventListener('dashboard-refresh', handleRefresh);
    return () => window.removeEventListener('dashboard-refresh', handleRefresh);
  }, []);

  const kundenMap = useMemo(() => {
    const m = new Map<string, Kunden>();
    kunden.forEach(r => m.set(r.record_id, r));
    return m;
  }, [kunden]);

  return { buchungen, setBuchungen, kunden, setKunden, loading, error, fetchAll, kundenMap };
}