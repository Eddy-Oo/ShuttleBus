import { useEffect, useMemo, useState } from 'react';
import { Bus, MapPin, AlertCircle, Route as RouteIcon } from 'lucide-react';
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
  const { stops, fetchActive: fetchStops } = useStopStore();
  const [routeStops, setRouteStops] = useState<Record<string, Stop[]>>({});
  const [loadError, setLoadError] = useState('');
  const [showMapDetails, setShowMapDetails] = useState(true);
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

  const routeColorById = useMemo(() => new Map(routes.map(r => [r.id, r.color])), [routes]);

  // Show every active route, every active stop, and all live vehicles together.
  const mapMarkers: MapMarker[] = [
    ...(showMapDetails ? stops : []).map(s => ({
      lat: s.latitude,
      lng: s.longitude,
      title: s.nameTh,
      subtitle: s.nameEn || undefined,
      color: '#64748b',
    })),
    ...vehicleLocations.map(location => ({
      id: location.vehicleId,
      lat: location.latitude,
      lng: location.longitude,
      title: location.vehicleName || `Vehicle ${location.vehicleId}`,
      subtitle: location.recordedAt ? `Updated ${new Date(location.recordedAt).toLocaleTimeString()}` : undefined,
      color: (location.routeId && routeColorById.get(location.routeId)) || '#0f766e',
      kind: 'vehicle' as const,
    })),
  ];

  const routePaths: MapPath[] = routes
    .map(route => routeLine(route, routeStops[route.id] || []))
    .filter((path): path is MapPath => path !== null);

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
            Rangsit University — View all active shuttle routes, stops, and live vehicles on one map
          </p>
        </div>

        {loadError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            <AlertCircle className="h-4 w-4" /> {loadError}
          </div>
        )}

        <section aria-label="All shuttle routes map">
          <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden shadow-sm">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-slate-400" />
              <h3 className="font-semibold text-slate-900 text-sm">All Routes</h3>
              <span className="ml-auto text-xs text-slate-500 whitespace-nowrap">
                {routesLoading ? 'Loading routes…' : `${routes.length} route${routes.length === 1 ? '' : 's'}`}
                {' · '}{vehicleLocations.length} live vehicle{vehicleLocations.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="relative">
              <LeafletMap
                markers={mapMarkers}
                routePaths={showMapDetails ? routePaths : []}
                className="h-[65vh] min-h-[520px] sm:h-[75vh] sm:min-h-[650px] w-full"
              />
              <button
                type="button"
                onClick={() => setShowMapDetails(value => !value)}
                aria-label={showMapDetails ? 'Hide stops and route paths' : 'Show stops and route paths'}
                aria-pressed={showRouteLines}
                title={showMapDetails ? 'Hide stops and route paths' : 'Show stops and route paths'}
                className="absolute right-4 top-4 z-[1000] rounded-full p-2 text-slate-800/70 opacity-40 transition hover:bg-white/70 hover:text-slate-900 hover:opacity-100 focus-visible:bg-white/90 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <RouteIcon className="h-5 w-5" />
                <span className="sr-only">Toggle stops and route paths</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 border-t border-slate-100 text-xs text-slate-500">
              <span className="flex items-center gap-2"><span className="w-3 h-3 rounded-full bg-slate-500" /> Stops</span>
              <span className="flex items-center gap-2"><span className="w-5 h-1 rounded bg-blue-600" /> {showMapDetails ? 'Stops and route paths are visible' : 'Stops and route paths are hidden — use the map control to show them'}</span>
              <span className="flex items-center gap-2"><span>🚌</span> Live vehicles</span>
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
