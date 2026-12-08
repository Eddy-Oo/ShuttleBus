import { useEffect, useMemo, useState } from 'react';
import { Bus, MapPin, AlertCircle, Route as RouteIcon, ChevronDown, Check } from 'lucide-react';
import { useRouteStore, useStopStore } from '../store';
import { routeStopApi } from '../api';
import LeafletMap, { type MapMarker, type MapPath } from '../components/LeafletMap';
import RealtimeStatus from '../components/RealtimeStatus';
import { useVehicleRealtime } from '../realtime/useVehicleRealtime';
import type { Stop, Route } from '../types';

/** Ordered stops for a route (sorted by stopOrder, inactive/missing stops dropped). */
function orderedStops(routeStops: { stopOrder: number; stop?: Stop }[]): Stop[] {
  return [...routeStops]
    .sort((a, b) => a.stopOrder - b.stopOrder)
    .flatMap(rs => (rs.stop ? [rs.stop] : []));
}

/** Route line: stored GeoJSON geometry, or a fallback through the ordered stops. */
function routeLine(route: Route, stops: Stop[]): MapPath | null {
  const coords = route.geometry?.coordinates;
  if (coords && coords.length > 1) {
    return { color: route.color, points: coords.map(([lng, lat]) => ({ lat, lng })) };
  }
  if (stops.length > 1) {
    return { color: route.color, dashed: true, points: stops.map(s => ({ lat: s.latitude, lng: s.longitude })) };
  }
  return null;
}

export default function HomePage() {
  const { routes, loading: routesLoading, fetchActive } = useRouteStore();
  const { fetchActive: fetchStops } = useStopStore();
  const [routeStops, setRouteStops] = useState<Record<string, Stop[]>>({});
  const [loadError, setLoadError] = useState('');
  const [routeMenuOpen, setRouteMenuOpen] = useState(false);
  // null means all active routes are selected by default.
  const [selectedRouteIds, setSelectedRouteIds] = useState<string[] | null>(null);
  const { status: realtimeStatus, locations: vehicleLocations } = useVehicleRealtime();

  useEffect(() => {
    void fetchActive();
    void fetchStops();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const results = await Promise.all(routes.map(r => routeStopApi.getPublicByRoute(r.id)));
      if (cancelled) return;
      const next: Record<string, Stop[]> = {};
      let failed = false;
      routes.forEach((route, index) => {
        const res = results[index]!;
        if (!res.success) failed = true;
        next[route.id] = orderedStops(res.data || []);
      });
      setRouteStops(next);
      setLoadError(failed ? 'Some route stops could not be loaded from the server.' : '');
    };
    if (routes.length > 0) void load();
    else setRouteStops({});
    return () => { cancelled = true; };
  }, [routes]);

  const visibleRoutes = useMemo(
    () => selectedRouteIds === null ? routes : routes.filter(route => selectedRouteIds.includes(route.id)),
    [routes, selectedRouteIds],
  );

  const routeColorById = useMemo(() => new Map(routes.map(r => [r.id, r.color])), [routes]);

  // Only show stops that belong to the selected routes, without duplicate markers.
  const selectedStops = useMemo(() => {
    const unique = new Map<string, Stop>();
    visibleRoutes.forEach(route => {
      (routeStops[route.id] || []).forEach(stop => unique.set(stop.id, stop));
    });
    return [...unique.values()];
  }, [visibleRoutes, routeStops]);

  const selectedRouteIdSet = useMemo(() => new Set(visibleRoutes.map(route => route.id)), [visibleRoutes]);

  const mapMarkers: MapMarker[] = [
    ...selectedStops.map(s => ({
      lat: s.latitude,
      lng: s.longitude,
      title: s.nameTh,
      subtitle: s.nameEn || undefined,
      color: '#64748b',
    })),
    ...vehicleLocations
      .filter(location => !location.routeId || selectedRouteIdSet.has(location.routeId))
      .map(location => ({
        id: location.vehicleId,
        lat: location.latitude,
        lng: location.longitude,
        title: location.vehicleName || `Vehicle ${location.vehicleId}`,
        subtitle: location.recordedAt ? `Updated ${new Date(location.recordedAt).toLocaleTimeString()}` : undefined,
        color: (location.routeId && routeColorById.get(location.routeId)) || '#0f766e',
        kind: 'vehicle' as const,
      })),
  ];

  const routePaths: MapPath[] = visibleRoutes
    .map(route => routeLine(route, routeStops[route.id] || []))
    .filter((path): path is MapPath => path !== null);

  const selectedRouteLabel = (selectedRouteIds === null || selectedRouteIds.length === routes.length)
    ? 'All routes'
    : selectedRouteIds?.length
      ? `${selectedRouteIds.length} route${selectedRouteIds.length === 1 ? '' : 's'} selected`
      : 'No routes selected';

  const toggleRoute = (routeId: string) => {
    const current = selectedRouteIds === null ? routes.map(route => route.id) : selectedRouteIds;
    const next = current.includes(routeId)
      ? current.filter(id => id !== routeId)
      : [...current, routeId];
    setSelectedRouteIds(next.length === routes.length ? null : next);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <header className="sticky top-0 z-[1100] bg-white/80 backdrop-blur-md border-b border-slate-100">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center">
              <Bus className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-900 leading-tight">ShuttleTrack</h1>
              <p className="text-[10px] text-slate-400">Campus Shuttle</p>
            </div>
          </div>
          <RealtimeStatus status={realtimeStatus} />
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        <div className="text-center mb-6">
          <h2 className="text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight">
            Campus <span className="text-blue-600">Shuttle Map</span>
          </h2>
          <p className="text-slate-500 mt-2 text-sm sm:text-base">
            Rangsit University — Choose a shuttle route to view its path, stops, and live vehicles
          </p>
        </div>

        {loadError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            <AlertCircle className="h-4 w-4" /> {loadError}
          </div>
        )}

        <section aria-label="Shuttle route map">
          <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden shadow-sm">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-3">
              <MapPin className="w-4 h-4 text-slate-400" />
              <h3 className="font-semibold text-slate-900 text-sm">Shuttle Map</h3>
              <span className="ml-auto text-xs text-slate-500 whitespace-nowrap">
                {routesLoading ? 'Loading routes…' : `${visibleRoutes.length} of ${routes.length} routes`}
                {' · '}{vehicleLocations.length} live vehicles
              </span>
            </div>
            <div className="relative">
              <LeafletMap
                markers={mapMarkers}
                routePaths={routePaths}
                className="h-[65vh] min-h-[520px] sm:h-[75vh] sm:min-h-[650px] w-full"
              />

              <div className="absolute right-4 top-4 z-[1000]">
                <button
                  type="button"
                  onClick={() => setRouteMenuOpen(open => !open)}
                  aria-expanded={routeMenuOpen}
                  aria-haspopup="true"
                  aria-label="Choose shuttle routes"
                  className="flex items-center gap-2 rounded-xl border border-white/80 bg-white/95 px-3 py-2 text-sm font-semibold text-slate-800 shadow-lg backdrop-blur transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <RouteIcon className="h-4 w-4" />
                  <span>Routes</span>
                  <ChevronDown className={`h-4 w-4 transition-transform ${routeMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                <div
                  className={`absolute right-0 top-full mt-2 w-64 origin-top-right overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl transition-[opacity,transform,visibility] duration-200 ease-out ${
                    routeMenuOpen
                      ? 'visible translate-x-0 opacity-100'
                      : 'invisible pointer-events-none translate-x-3 opacity-0'
                  }`}
                  aria-hidden={!routeMenuOpen}
                >                  <div className="mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Available routes</span>
                      <button
                        type="button"
                        onClick={() => setSelectedRouteIds(null)}
                        className="text-xs font-medium text-blue-600 hover:text-blue-700"
                      >
                        Show all
                      </button>
                    </div>
                    {routesLoading ? (
                      <p className="px-3 py-4 text-sm text-slate-500">Loading routes…</p>
                    ) : routes.length === 0 ? (
                      <p className="px-3 py-4 text-sm text-slate-500">No active routes available.</p>
                    ) : (
                      <div className="max-h-64 overflow-y-auto py-1">
                        {routes.map(route => {
                          const checked = selectedRouteIdSet.has(route.id);
                          return (
                            <button
                              key={route.id}
                              type="button"
                              onClick={() => toggleRoute(route.id)}
                              aria-pressed={checked}
                              className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                            >
                              <span
                                className="h-3 w-3 shrink-0 rounded-full border border-black/10"
                                style={{ backgroundColor: route.color }}
                              />
                              <span className="min-w-0 flex-1 truncate text-slate-700">{route.name}</span>
                              {checked && <Check className="h-4 w-4 shrink-0 text-blue-600" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
                      {selectedRouteLabel}
                    </div>
                  </div>
                )}

                </div>              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-100 bg-white mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 text-center">
          <p className="text-xs text-slate-400">ShuttleTrack &copy; 2026 — Rangsit University</p>
        </div>
      </footer>
    </div>
  );
}
