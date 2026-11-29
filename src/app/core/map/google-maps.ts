/** What every use of the Google Maps JavaScript API starts from. */
export interface GoogleMapsApi {
  importLibrary(name: string): Promise<unknown>;
}

interface GoogleWindow {
  google?: { maps: GoogleMapsApi };
  cdmGoogleReady?: () => void;
}

const LOAD_TIMEOUT_MS = 20_000;

let loading: Promise<GoogleMapsApi> | undefined;
let loadedKey = '';

/**
 * Google Maps. Its API may only be loaded from Google itself, so this is the
 * one script that does not ship with the app; it loads only when the user
 * chose Google and entered a key.
 */
export function loadGoogleMaps(key: string): Promise<GoogleMapsApi> {
  const scope = globalThis as unknown as GoogleWindow;
  // The API can be loaded only once; another key needs a new start.
  if (loading && loadedKey === key) return loading;
  if (loading) return Promise.reject(new Error('Google Maps needs a restart for another key.'));
  loadedKey = key;
  loading = new Promise<GoogleMapsApi>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Google Maps timed out.')), LOAD_TIMEOUT_MS);
    scope.cdmGoogleReady = () => {
      clearTimeout(timer);
      if (scope.google) resolve(scope.google.maps);
      else reject(new Error('Google Maps failed.'));
    };
    const script = document.createElement('script');
    script.async = true;
    script.src =
      'https://maps.googleapis.com/maps/api/js?v=weekly&loading=async&callback=cdmGoogleReady' +
      '&region=CH&key=' +
      encodeURIComponent(key);
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('Google Maps is not reachable.'));
    };
    document.head.append(script);
  });
  loading.catch(() => (loading = undefined));
  return loading;
}

/**
 * Calls `onRefused` when Google refuses the key (it reports that through one global
 * function). Returns what ends it; earlier listeners keep being told.
 */
export function onGoogleKeyRefused(onRefused: () => void): () => void {
  const scope = globalThis as unknown as { gm_authFailure?: () => void };
  const before = scope.gm_authFailure;
  let active = true;
  const own = () => {
    before?.();
    if (active) onRefused();
  };
  scope.gm_authFailure = own;
  return () => {
    active = false;
    if (scope.gm_authFailure === own) scope.gm_authFailure = before;
  };
}
