import { Capacitor, registerPlugin } from '@capacitor/core';
import { holdNativeLayer } from '@core/device';
import { loadGoogleMaps, onGoogleKeyRefused } from '@core/map';
import { GoogleCamera } from '../domain/backdrop';

/** Google's own 3D map below the car; the scene sets its camera for every frame. */
export interface GoogleBackdrop {
  setCamera(camera: GoogleCamera, time: number): void;
  close(): void;
}

/**
 * Opens the map with what this build has: the native SDK in the apps
 * (`plugins/google-native`), otherwise the 3D map of the Maps JavaScript API.
 * Both events may come later: Google turned the key down, or the map broke.
 */
export function openGoogleBackdrop(
  container: HTMLElement,
  key: string,
  camera: GoogleCamera,
  events: GoogleBackdropEvents,
): Promise<GoogleBackdrop> {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('GoogleNative')
    ? NativeGoogleBackdrop.open(container, key, camera)
    : WebGoogleBackdrop.open(container, key, camera, events);
}

export interface GoogleBackdropEvents {
  onKeyRefused(): void;
  onFailed(): void;
}

/** Google shows its 3D map only with hardware acceleration; software drawing is refused. */
function hardwareGraphics(): boolean {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return context !== null;
}

function place(container: HTMLElement, native: boolean): HTMLElement {
  const element = document.createElement('div');
  // `backdrop-native` makes the view around it transparent (scene-view.scss).
  element.className = native ? 'backdrop backdrop-native' : 'backdrop';
  // The scene above takes all touches.
  element.style.pointerEvents = 'none';
  container.prepend(element);
  return element;
}

/** The part of `Map3DElement` (library `maps3d`) that is used here. */
interface Map3d extends HTMLElement {
  center: { lat: number; lng: number; altitude: number };
  heading: number;
  tilt: number;
  range: number;
  fov: number;
}
interface Maps3dLibrary {
  Map3DElement: new (options: object) => Map3d;
}

const view = ({ lat, lon, altitude, heading, tilt, range, fov }: GoogleCamera) => ({
  center: { lat, lng: lon, altitude },
  heading,
  tilt,
  range,
  fov,
});

/** 3D Maps of the Maps JavaScript API. Looked at in no browser yet. */
class WebGoogleBackdrop implements GoogleBackdrop {
  private closed = false;

  private constructor(
    private readonly element: HTMLElement,
    private readonly map: Map3d,
    private readonly release: () => void,
  ) {}

  static async open(
    container: HTMLElement,
    key: string,
    camera: GoogleCamera,
    events: GoogleBackdropEvents,
  ): Promise<WebGoogleBackdrop> {
    if (!hardwareGraphics()) throw new Error('No hardware acceleration for the Google 3D map.');
    const release = onGoogleKeyRefused(() => events.onKeyRefused());
    const element = place(container, false);
    try {
      const api = await loadGoogleMaps(key);
      const { Map3DElement } = (await api.importLibrary('maps3d')) as Maps3dLibrary;
      const map = new Map3DElement({ ...view(camera), mode: 'SATELLITE', defaultUIHidden: true });
      map.style.display = 'block';
      map.style.width = '100%';
      map.style.height = '100%';
      // There is no event for "ready"; a map that cannot start says so later.
      map.addEventListener('gmp-error', () => events.onFailed(), { once: true });
      element.append(map);
      return new WebGoogleBackdrop(element, map, release);
    } catch (error) {
      release();
      element.remove();
      throw error;
    }
  }

  setCamera(camera: GoogleCamera): void {
    if (this.closed) return;
    Object.assign(this.map, view(camera));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.release();
    this.element.remove();
  }
}

interface NativeFrame {
  /** CSS pixels, relative to the web view */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * `plugins/google-native`: one photorealistic 3D map of Google behind the web view
 * (Maps 3D SDK for iOS and Android). There is no web implementation.
 */
interface GoogleNativePlugin {
  create(options: {
    key: string;
    frame: NativeFrame;
    camera: GoogleCamera;
    /** roads and place names on the map */
    labels: boolean;
  }): Promise<void>;
  setCamera(options: { camera: GoogleCamera }): Promise<void>;
  setFrame(options: { frame: NativeFrame }): Promise<void>;
  destroy(): Promise<void>;
}

const GoogleNative = registerPlugin<GoogleNativePlugin>('GoogleNative');
const FRAME_CHECK_MS = 500;

/** The native SDK. NOT run on a device yet. */
class NativeGoogleBackdrop implements GoogleBackdrop {
  private closed = false;
  private lastFrame = '';
  private lastFrameCheck = 0;
  private readonly release = holdNativeLayer();

  private constructor(private readonly element: HTMLElement) {}

  static async open(
    container: HTMLElement,
    key: string,
    camera: GoogleCamera,
  ): Promise<NativeGoogleBackdrop> {
    const backdrop = new NativeGoogleBackdrop(place(container, true));
    try {
      const frame = backdrop.frame();
      backdrop.lastFrame = JSON.stringify(frame);
      await GoogleNative.create({ key, frame, camera, labels: false });
      return backdrop;
    } catch (error) {
      backdrop.close();
      throw error;
    }
  }

  setCamera(camera: GoogleCamera, time: number): void {
    if (this.closed) return;
    void GoogleNative.setCamera({ camera }).catch(() => undefined);
    if (time - this.lastFrameCheck < FRAME_CHECK_MS) return;
    this.lastFrameCheck = time;
    // The view may have moved or changed its size (rotation, side sheet).
    const frame = this.frame();
    const text = JSON.stringify(frame);
    if (text === this.lastFrame) return;
    this.lastFrame = text;
    void GoogleNative.setFrame({ frame }).catch(() => undefined);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.release();
    this.element.remove();
    void GoogleNative.destroy().catch(() => undefined);
  }

  private frame(): NativeFrame {
    const { left, top, width, height } = this.element.getBoundingClientRect();
    return { x: left, y: top, width, height };
  }
}
