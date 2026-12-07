const DEFAULT_TIMEOUT_MS = 10_000;

let loaderPromise = null;
let googleAuthFailed = false;

export function getGoogleMapsBrowserKey() {
  return String(import.meta.env?.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
}

export function getGoogleMapsMapId() {
  return String(import.meta.env?.VITE_GOOGLE_MAPS_MAP_ID ?? '').trim();
}

export function isGoogleMapsConfigured() {
  return Boolean(getGoogleMapsBrowserKey()) && !googleAuthFailed;
}

export function hasGoogleMapsAuthFailed() {
  return googleAuthFailed;
}

export function resetGoogleMapsLoaderForTests() {
  loaderPromise = null;
  googleAuthFailed = false;
}

export function decodeEncodedPolyline(encoded) {
  if (typeof encoded !== 'string' || !encoded.length) return [];
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    const decodedLat = Number((lat / 1e5).toFixed(6));
    const decodedLng = Number((lng / 1e5).toFixed(6));
    if (Number.isFinite(decodedLat) && Number.isFinite(decodedLng)) {
      points.push({ lat: decodedLat, lng: decodedLng });
    }
  }
  return points;
}

export function buildGoogleMapsDirectionsUrl({ origin, destination, travelMode = 'DRIVE' } = {}) {
  const toParam = (point) => {
    if (!point) return '';
    if (typeof point === 'string') return point.trim();
    const lat = point.lat ?? point.location?.lat;
    const lng = point.lng ?? point.location?.lng;
    if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat},${lng}`;
    return String(point.name ?? point.address ?? '').trim();
  };

  const params = new URLSearchParams({ api: '1' });
  const orig = toParam(origin);
  const dest = toParam(destination);
  if (orig) params.set('origin', orig);
  if (dest) params.set('destination', dest);
  const modeMap = {
    DRIVE: 'driving',
    WALK: 'walking',
    TWO_WHEELER: 'driving',
    TRANSIT: 'transit',
    BICYCLE: 'bicycling',
  };
  params.set('travelmode', modeMap[String(travelMode).toUpperCase()] ?? 'driving');
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function loadGoogleMapsApi({ timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Maps JS API requires a browser environment.'));
  }

  const apiKey = getGoogleMapsBrowserKey();
  if (!apiKey) {
    return Promise.reject(new Error('VITE_GOOGLE_MAPS_API_KEY is not configured.'));
  }

  if (googleAuthFailed) {
    return Promise.reject(new Error('Google Maps authentication failed.'));
  }

  if (window.google?.maps?.Map) {
    return Promise.resolve(window.google.maps);
  }

  if (loaderPromise) return loaderPromise;

  loaderPromise = new Promise((resolve, reject) => {
    const previousAuthFailure = window.gm_authFailure;
    let settled = false;

    const fail = (message) => {
      if (settled) return;
      settled = true;
      loaderPromise = null;
      reject(new Error(message));
    };

    window.gm_authFailure = (...args) => {
      googleAuthFailed = true;
      if (typeof previousAuthFailure === 'function') {
        try {
          previousAuthFailure(...args);
        } catch {
          // Ignore upstream handler error.
        }
      }
      fail('Google Maps browser key authentication failed.');
    };

    const callbackName = '__apsrtcInitGoogleMaps';
    const timer = window.setTimeout(() => {
      fail('Google Maps JS API load timed out.');
    }, timeoutMs);

    window[callbackName] = () => {
      window.clearTimeout(timer);
      if (settled) return;
      if (googleAuthFailed || !window.google?.maps?.Map) {
        fail('Google Maps JS API did not initialize cleanly.');
        return;
      }
      settled = true;
      resolve(window.google.maps);
    };

    const existing = document.querySelector('script[data-apsrtc-google-maps="true"]');
    if (existing) {
      if (window.google?.maps?.Map) {
        window.clearTimeout(timer);
        settled = true;
        resolve(window.google.maps);
      }
      return;
    }

    const script = document.createElement('script');
    const params = new URLSearchParams({
      key: apiKey,
      libraries: 'places,geometry,marker',
      v: 'weekly',
      callback: callbackName,
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    script.defer = true;
    script.dataset.apsrtcGoogleMaps = 'true';
    script.onerror = () => {
      window.clearTimeout(timer);
      fail('Failed to load Google Maps JS API script.');
    };
    document.head.appendChild(script);
  });

  return loaderPromise;
}
