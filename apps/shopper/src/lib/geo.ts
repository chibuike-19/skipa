// Distance to stores, worked out on the phone (D-11, NF-29). The position lives only in memory for
// as long as the Stores tab needs it: it is never stored, never logged and never sent anywhere.
import { useCallback, useState } from 'react';

export interface Point {
  latitude: number;
  longitude: number;
}

const EARTH_KM = 6371;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function distanceKm(a: Point, b: Point): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type LocationState =
  | { status: 'idle' }
  | { status: 'locating' }
  | { status: 'ready'; position: Point }
  | { status: 'denied' };

// Held for the tab's lifetime only, so Near me doesn't ask again on every visit to Stores.
let remembered: Point | null = null;

export function useLocation() {
  const [state, setState] = useState<LocationState>(
    remembered === null ? { status: 'idle' } : { status: 'ready', position: remembered },
  );
  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setState({ status: 'denied' });
      return;
    }
    setState({ status: 'locating' });
    navigator.geolocation.getCurrentPosition(
      (p) => {
        remembered = { latitude: p.coords.latitude, longitude: p.coords.longitude };
        setState({ status: 'ready', position: remembered });
      },
      () => {
        setState({ status: 'denied' });
      },
      { enableHighAccuracy: false, maximumAge: 300_000, timeout: 15_000 },
    );
  }, []);
  return { location: state, locate };
}

/** Tests only. */
export function forgetLocation(): void {
  remembered = null;
}
