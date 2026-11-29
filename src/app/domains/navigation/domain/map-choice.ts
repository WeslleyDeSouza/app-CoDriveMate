export type MapKind = 'mapbox' | 'mapboxnav' | 'google' | 'ofm';

export interface MapPreference {
  readonly baseMap: 'auto' | 'ofm' | 'mapbox' | 'mapboxnav' | 'google';
  readonly routingProvider: 'auto' | 'google' | 'mapbox' | 'osm';
}

/** Whose routes belong on a map. */
export function providerOf(kind: MapKind): 'mapbox' | 'google' | 'osm' {
  return kind === 'ofm' ? 'osm' : kind === 'google' ? 'google' : 'mapbox';
}

/**
 * Whose routes may lie on a map, best first. Map and route come from the same provider;
 * `googleOnMapbox` is the owner's own choice to put Google's route on the Mapbox map,
 * against Google's terms (setting `map.googleRouteOnMapbox`, off by default).
 */
export function routeProvidersFor(
  kind: MapKind,
  googleOnMapbox: boolean,
): readonly ('mapbox' | 'google' | 'osm')[] {
  const own = providerOf(kind);
  return own === 'mapbox' && googleOnMapbox ? ['google', 'mapbox'] : [own];
}

/**
 * Which map to show. Map and route always come from the same provider: the
 * map decides, the route follows. Google only if the user asks for it.
 */
export function chooseMap(
  preference: MapPreference,
  mapboxUsable: boolean,
  googleUsable = false,
): MapKind {
  const { baseMap, routingProvider } = preference;
  const wantsGoogle = baseMap === 'google' || (baseMap === 'auto' && routingProvider === 'google');
  if (wantsGoogle && googleUsable) return 'google';
  if (!mapboxUsable || preference.baseMap === 'ofm') return 'ofm';
  if (preference.baseMap === 'mapbox' || preference.baseMap === 'mapboxnav') {
    return preference.baseMap;
  }
  return preference.routingProvider === 'osm' ? 'ofm' : 'mapbox';
}
