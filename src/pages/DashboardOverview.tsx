import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichBuchungen } from '@/lib/enrich';
import type { EnrichedBuchungen } from '@/types/enriched';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { formatDate, formatDateTime, lookupKey } from '@/lib/formatters';
import { useState, useMemo, useCallback } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { IconAlertCircle, IconTool, IconRefresh, IconCheck, IconCalendarEvent, IconUsers, IconBuildingStore, IconClipboardList, IconPlus, IconPencil, IconTrash, IconFilter, IconX } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { de } from 'date-fns/locale';
import { parseISO, isAfter, isBefore, startOfToday, isWithinInterval, startOfDay, endOfDay } from 'date-fns';
import {
  CalendarWidget,
  type CalendarEvent,
  type CalendarTone,
} from '@/components/widgets/CalendarWidget';
import {
  RecordOverlay,
  RecordHeader,
  RecordSection,
  RecordField,
  RecordRelation,
  RecordAttachments,
  useRecordOverlayStack,
} from '@/components/widgets/RecordView';
import { BuchungenDialog } from '@/components/dialogs/BuchungenDialog';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { StatCard } from '@/components/StatCard';

const APPGROUP_ID = '6a281d344970195c7d411be0';
const REPAIR_ENDPOINT = '/claude/build/repair';

// Map Buchung status key → CalendarTone
function toneForBuchung(b: EnrichedBuchungen): CalendarTone {
  const s = lookupKey(b.fields.status);
  if (s === 'bestaetigt') return 'success';
  if (s === 'anfrage') return 'primary';
  if (s === 'storniert') return 'destructive';
  if (s === 'durchgefuehrt') return 'default';
  return 'default';
}

// Status → badge variant
const STATUS_BADGE: Record<string, string> = {
  anfrage: 'bg-blue-100 text-blue-700',
  bestaetigt: 'bg-green-100 text-green-700',
  durchgefuehrt: 'bg-gray-100 text-gray-700',
  storniert: 'bg-red-100 text-red-700',
};

const STATUS_LABEL: Record<string, string> = {
  anfrage: 'Anfrage',
  bestaetigt: 'Bestätigt',
  durchgefuehrt: 'Durchgeführt',
  storniert: 'Storniert',
};

const ART_LABEL: Record<string, string> = {
  hochzeit: 'Hochzeit',
  tagung: 'Tagung',
  firmenfeier: 'Firmenfeier',
  sonstige: 'Sonstige',
};

export default function DashboardOverview() {
  const {
    buchungen, kunden,
    kundenMap,
    loading, error, fetchAll,
  } = useDashboardData();

  const enrichedBuchungen = enrichBuchungen(buchungen, { kundenMap });

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<EnrichedBuchungen | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EnrichedBuchungen | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('alle');

  // Record overlay stack
  const overlay = useRecordOverlayStack<{ id: string }>();

  // Prefill state for new bookings from calendar empty-click
  const [defaultDatePrefill, setDefaultDatePrefill] = useState<string | undefined>(undefined);

  // Compute stats
  const today = startOfToday();
  const stats = useMemo(() => {
    const total = enrichedBuchungen.length;
    const bestätigt = enrichedBuchungen.filter(b => lookupKey(b.fields.status) === 'bestaetigt').length;
    const anfragen = enrichedBuchungen.filter(b => lookupKey(b.fields.status) === 'anfrage').length;
    const laufend = enrichedBuchungen.filter(b => {
      if (!b.fields.beginn || !b.fields.ende) return false;
      try {
        const from = parseISO(b.fields.beginn);
        const to = parseISO(b.fields.ende);
        return isWithinInterval(today, { start: startOfDay(from), end: endOfDay(to) });
      } catch { return false; }
    }).length;
    return { total, bestätigt, anfragen, laufend };
  }, [enrichedBuchungen, today]);

  // Filter for the list
  const filteredBuchungen = useMemo(() => {
    if (filterStatus === 'alle') return enrichedBuchungen;
    return enrichedBuchungen.filter(b => lookupKey(b.fields.status) === filterStatus);
  }, [enrichedBuchungen, filterStatus]);

  // Calendar events
  const events = useMemo<CalendarEvent[]>(
    () =>
      enrichedBuchungen
        .filter(b => !!b.fields.beginn)
        .map(b => ({
          id: `buchung:${b.record_id}`,
          start: b.fields.beginn!.slice(0, 16),
          end: b.fields.ende ? b.fields.ende.slice(0, 16) : undefined,
          allDay: false,
          title: b.fields.veranstaltungstitel ?? b.kundeName ?? 'Buchung',
          subtitle: `${b.kundeName}${b.fields.veranstaltungsart ? ` · ${lookupKey(b.fields.veranstaltungsart) ? ART_LABEL[lookupKey(b.fields.veranstaltungsart)!] ?? b.fields.veranstaltungsart.label : ''}` : ''}`,
          tone: toneForBuchung(b),
        })),
    [enrichedBuchungen],
  );

  // Reschedule on drag
  const reschedule = useCallback(async (eventId: string, newStart: string, newEnd?: string) => {
    const rid = eventId.split(':')[1];
    if (!rid) return;
    try {
      await LivingAppsService.updateBuchungenEntry(rid, {
        beginn: newStart,
        ...(newEnd ? { ende: newEnd } : {}),
      });
      fetchAll();
    } catch {
      fetchAll();
    }
  }, [fetchAll]);

  // Open overlay for a booking
  const currentBuchung = overlay.top ? enrichedBuchungen.find(b => b.record_id === overlay.top!.id) : undefined;
  const currentKunde = currentBuchung ? kundenMap.get(extractRecordId(currentBuchung.fields.kunde) ?? '') : undefined;

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await LivingAppsService.deleteBuchungenEntry(deleteTarget.record_id);
    fetchAll();
    setDeleteTarget(null);
    overlay.close();
  };

  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Buchungsübersicht</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Saalverwaltung für bis zu 200 Gäste</p>
        </div>
        <Button
          size="sm"
          onClick={() => { setEditingRecord(null); setDefaultDatePrefill(undefined); setDialogOpen(true); }}
          className="shrink-0"
        >
          <IconPlus size={16} className="mr-1.5 shrink-0" />
          Neue Buchung
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          title="Buchungen gesamt"
          value={String(stats.total)}
          description="Alle Einträge"
          icon={<IconCalendarEvent size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Bestätigt"
          value={String(stats.bestätigt)}
          description="Fixierte Buchungen"
          icon={<IconCheck size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Anfragen"
          value={String(stats.anfragen)}
          description="Noch offen"
          icon={<IconClipboardList size={18} className="text-muted-foreground" />}
        />
        <StatCard
          title="Heute laufend"
          value={String(stats.laufend)}
          description="Aktive Veranstaltungen"
          icon={<IconBuildingStore size={18} className="text-muted-foreground" />}
        />
      </div>

      {/* Calendar */}
      <div className="rounded-2xl overflow-hidden border border-border">
        <CalendarWidget
          events={events}
          locale={de}
          defaultView="month"
          weekStartsOn={1}
          views={['month', 'week', 'day', 'agenda']}
          onEventClick={ev => overlay.replace({ id: ev.id.split(':')[1] ?? '' })}
          onEventDrop={reschedule}
          onEventResize={async (eventId, newStart, newEnd) => {
            const rid = eventId.split(':')[1];
            if (!rid) return;
            try {
              await LivingAppsService.updateBuchungenEntry(rid, { beginn: newStart, ende: newEnd });
              fetchAll();
            } catch { fetchAll(); }
          }}
          onEmptyClick={(date) => {
            const iso = date.toISOString().slice(0, 16);
            setEditingRecord(null);
            setDefaultDatePrefill(iso);
            setDialogOpen(true);
          }}
          renderEvent={(ev, meta) => {
            const tone = ev.tone ?? 'default';
            const colorMap: Record<string, string> = {
              success: 'bg-green-100 text-green-800 border-green-200',
              primary: 'bg-blue-100 text-blue-800 border-blue-200',
              destructive: 'bg-red-100 text-red-700 border-red-200',
              default: 'bg-muted text-foreground border-border',
              warning: 'bg-yellow-100 text-yellow-800 border-yellow-200',
            };
            return (
              <div
                className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-xs border truncate ${colorMap[tone]} ${meta.isStart ? 'rounded-l' : ''} ${meta.isEnd ? 'rounded-r' : ''}`}
              >
                <span className="truncate font-medium">{ev.title}</span>
              </div>
            );
          }}
          renderDayBackground={(date) => {
            // Show utilization bar — count bookings covering this day
            const d = date.getTime();
            const count = enrichedBuchungen.filter(b => {
              if (!b.fields.beginn || lookupKey(b.fields.status) === 'storniert') return false;
              try {
                const from = parseISO(b.fields.beginn).getTime();
                const to = b.fields.ende ? parseISO(b.fields.ende).getTime() : from;
                return from <= d && d <= to;
              } catch { return false; }
            }).length;
            if (count === 0) return null;
            // Max capacity = 1 booking at a time (event hall)
            const pct = Math.min(100, count * 100);
            return (
              <div className="absolute inset-x-1 bottom-1 h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full ${count > 1 ? 'bg-destructive/50' : 'bg-primary/40'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            );
          }}
        />
      </div>

      {/* Booking list with filter */}
      <div className="rounded-2xl border border-border overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-border bg-secondary/30">
          <h2 className="font-semibold text-foreground flex items-center gap-2">
            <IconClipboardList size={18} className="shrink-0 text-muted-foreground" />
            Buchungsliste
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {['alle', 'anfrage', 'bestaetigt', 'durchgefuehrt', 'storniert'].map(s => (
              <button
                key={s}
                onClick={() => setFilterStatus(s)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  filterStatus === s
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                }`}
              >
                {s === 'alle' ? 'Alle' : STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </div>

        {filteredBuchungen.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
            <IconCalendarEvent size={40} stroke={1.5} />
            <p className="text-sm">Keine Buchungen gefunden</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => { setEditingRecord(null); setDefaultDatePrefill(undefined); setDialogOpen(true); }}
            >
              <IconPlus size={14} className="mr-1" />
              Erste Buchung anlegen
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">Veranstaltung</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap hidden sm:table-cell">Kunde</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap hidden md:table-cell">Art</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">Beginn</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap hidden lg:table-cell">Ende</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap hidden sm:table-cell">Gäste</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">Status</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {filteredBuchungen
                  .slice()
                  .sort((a, b) => {
                    const da = a.fields.beginn ?? '';
                    const db = b.fields.beginn ?? '';
                    return da > db ? -1 : da < db ? 1 : 0;
                  })
                  .map(b => {
                    const statusKey = lookupKey(b.fields.status) ?? '';
                    const artKey = lookupKey(b.fields.veranstaltungsart) ?? '';
                    return (
                      <tr
                        key={b.record_id}
                        className="border-b border-border last:border-0 hover:bg-muted/40 cursor-pointer transition-colors"
                        onClick={() => overlay.replace({ id: b.record_id })}
                      >
                        <td className="px-4 py-3 font-medium truncate max-w-[160px]">
                          {b.fields.veranstaltungstitel ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell truncate max-w-[140px]">
                          {b.kundeName || '—'}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground hidden md:table-cell">
                          {artKey ? ART_LABEL[artKey] ?? artKey : '—'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {formatDateTime(b.fields.beginn)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap hidden lg:table-cell text-muted-foreground">
                          {formatDateTime(b.fields.ende)}
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell text-muted-foreground">
                          {b.fields.gaestezahl ?? '—'}
                        </td>
                        <td className="px-4 py-3">
                          {statusKey ? (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE[statusKey] ?? 'bg-muted text-foreground'}`}>
                              {STATUS_LABEL[statusKey] ?? statusKey}
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                            <button
                              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                              onClick={() => { setEditingRecord(b); setDialogOpen(true); }}
                              title="Bearbeiten"
                            >
                              <IconPencil size={14} className="shrink-0" />
                            </button>
                            <button
                              className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                              onClick={() => setDeleteTarget(b)}
                              title="Löschen"
                            >
                              <IconTrash size={14} className="shrink-0" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record overlay */}
      <RecordOverlay
        open={overlay.open}
        onClose={overlay.close}
        onEdit={currentBuchung ? () => { setEditingRecord(currentBuchung); setDialogOpen(true); } : undefined}
        editLabel="Bearbeiten"
        ariaLabel="Buchung"
      >
        {currentBuchung && (
          <>
            <RecordHeader
              title={currentBuchung.fields.veranstaltungstitel ?? currentBuchung.kundeName ?? 'Buchung'}
              subtitle={currentBuchung.kundeName || undefined}
              badges={
                lookupKey(currentBuchung.fields.status) ? (
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE[lookupKey(currentBuchung.fields.status)!] ?? 'bg-muted text-foreground'}`}>
                    {STATUS_LABEL[lookupKey(currentBuchung.fields.status)!] ?? lookupKey(currentBuchung.fields.status)}
                  </span>
                ) : undefined
              }
              meta={
                currentBuchung.fields.beginn
                  ? `${formatDateTime(currentBuchung.fields.beginn)}${currentBuchung.fields.ende ? ` – ${formatDateTime(currentBuchung.fields.ende)}` : ''}`
                  : undefined
              }
            />
            <RecordSection title="Veranstaltung" cols={2}>
              <RecordField label="Titel" value={currentBuchung.fields.veranstaltungstitel} />
              <RecordField label="Art" value={lookupKey(currentBuchung.fields.veranstaltungsart) ? ART_LABEL[lookupKey(currentBuchung.fields.veranstaltungsart)!] ?? currentBuchung.fields.veranstaltungsart?.label : undefined} />
              <RecordField label="Beginn" value={currentBuchung.fields.beginn} format="datetime" />
              <RecordField label="Ende" value={currentBuchung.fields.ende} format="datetime" />
              <RecordField label="Gästezahl" value={currentBuchung.fields.gaestezahl != null ? String(currentBuchung.fields.gaestezahl) : undefined} />
            </RecordSection>
            {currentBuchung.fields.besondere_wuensche && (
              <RecordSection title="Besondere Wünsche">
                <RecordField label="" value={currentBuchung.fields.besondere_wuensche} format="longtext" />
              </RecordSection>
            )}
            {currentBuchung.fields.interne_anmerkungen && (
              <RecordSection title="Interne Anmerkungen">
                <RecordField label="" value={currentBuchung.fields.interne_anmerkungen} format="longtext" />
              </RecordSection>
            )}
            {currentKunde && (
              <RecordSection title="Kundendaten">
                <RecordField label="Name" value={`${currentKunde.fields.vorname ?? ''} ${currentKunde.fields.nachname ?? ''}`.trim() || undefined} />
                <RecordField label="Unternehmen" value={currentKunde.fields.unternehmen} />
                <RecordField label="E-Mail" value={currentKunde.fields.email} format="email" />
                <RecordField label="Telefon" value={currentKunde.fields.telefon} />
              </RecordSection>
            )}
            <RecordAttachments appId={APP_IDS.BUCHUNGEN} recordId={currentBuchung.record_id} />
          </>
        )}
      </RecordOverlay>

      {/* Create / Edit dialog */}
      <BuchungenDialog
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); setEditingRecord(null); setDefaultDatePrefill(undefined); }}
        onSubmit={async (fields) => {
          if (editingRecord) {
            await LivingAppsService.updateBuchungenEntry(editingRecord.record_id, fields);
          } else {
            await LivingAppsService.createBuchungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={
          editingRecord
            ? editingRecord.fields
            : defaultDatePrefill
            ? { beginn: defaultDatePrefill }
            : undefined
        }
        recordId={editingRecord?.record_id}
        kundenList={kunden}
        enablePhotoScan={AI_PHOTO_SCAN['Buchungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Buchungen']}
      />

      {/* Delete confirmation */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Buchung löschen"
        description={`Buchung „${deleteTarget?.fields.veranstaltungstitel ?? deleteTarget?.kundeName ?? 'Diese Buchung'}" wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.`}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}

function DashboardError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const [repairing, setRepairing] = useState(false);
  const [repairStatus, setRepairStatus] = useState('');
  const [repairDone, setRepairDone] = useState(false);
  const [repairFailed, setRepairFailed] = useState(false);

  const handleRepair = async () => {
    setRepairing(true);
    setRepairStatus('Reparatur wird gestartet...');
    setRepairFailed(false);

    const errorContext = JSON.stringify({
      type: 'data_loading',
      message: error.message,
      stack: (error.stack ?? '').split('\n').slice(0, 10).join('\n'),
      url: window.location.href,
    });

    try {
      const resp = await fetch(REPAIR_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ appgroup_id: APPGROUP_ID, error_context: errorContext }),
      });

      if (!resp.ok || !resp.body) {
        setRepairing(false);
        setRepairFailed(true);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data: ')) continue;
          const content = line.slice(6);
          if (content.startsWith('[STATUS]')) {
            setRepairStatus(content.replace(/^\[STATUS]\s*/, ''));
          }
          if (content.startsWith('[DONE]')) {
            setRepairDone(true);
            setRepairing(false);
          }
          if (content.startsWith('[ERROR]') && !content.includes('Dashboard-Links')) {
            setRepairFailed(true);
          }
        }
      }
    } catch {
      setRepairing(false);
      setRepairFailed(true);
    }
  };

  if (repairDone) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <div className="w-12 h-12 rounded-2xl bg-green-500/10 flex items-center justify-center">
          <IconCheck size={22} className="text-green-500" />
        </div>
        <div className="text-center">
          <h3 className="font-semibold text-foreground mb-1">Dashboard repariert</h3>
          <p className="text-sm text-muted-foreground max-w-xs">Das Problem wurde behoben. Bitte laden Sie die Seite neu.</p>
        </div>
        <Button size="sm" onClick={() => window.location.reload()}>
          <IconRefresh size={14} className="mr-1" />Neu laden
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-24 gap-4">
      <div className="w-12 h-12 rounded-2xl bg-destructive/10 flex items-center justify-center">
        <IconAlertCircle size={22} className="text-destructive" />
      </div>
      <div className="text-center">
        <h3 className="font-semibold text-foreground mb-1">Fehler beim Laden</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          {repairing ? repairStatus : error.message}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={onRetry} disabled={repairing}>Erneut versuchen</Button>
        <Button size="sm" onClick={handleRepair} disabled={repairing}>
          {repairing
            ? <span className="inline-block w-3.5 h-3.5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin mr-1" />
            : <IconTool size={14} className="mr-1" />}
          {repairing ? 'Reparatur läuft...' : 'Dashboard reparieren'}
        </Button>
      </div>
      {repairFailed && <p className="text-sm text-destructive">Automatische Reparatur fehlgeschlagen. Bitte kontaktieren Sie den Support.</p>}
    </div>
  );
}
