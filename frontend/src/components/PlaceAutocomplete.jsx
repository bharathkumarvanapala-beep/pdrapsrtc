import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MapPin, Navigation } from 'lucide-react';
import { apiRequest, searchPlaces } from '../lib/api.js';

function rankLocalStops(stops = [], query = '', limit = 8) {
  const q = String(query ?? '').trim().toLowerCase();
  const scored = [];
  for (const stop of stops) {
    const name = String(stop.name ?? '');
    const code = String(stop.code ?? '');
    const city = String(stop.city ?? '');
    const mandal = String(stop.mandal ?? '');
    const district = String(stop.district ?? '');
    const fields = [name, code, city, mandal, district].map((v) => v.toLowerCase());

    let score = 0;
    if (!q) {
      score = stop.isHub ? 10 : 1;
    } else if (name.toLowerCase() === q || code.toLowerCase() === q) {
      score = 100;
    } else if (name.toLowerCase().startsWith(q) || code.toLowerCase().startsWith(q)) {
      score = 75;
    } else if (fields.some((f) => f.startsWith(q))) {
      score = 55;
    } else if (fields.some((f) => f.includes(q))) {
      score = 35;
    }

    if (score > 0) {
      if (stop.isHub) score += 5;
      scored.push({ stop, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || String(a.stop.name).localeCompare(String(b.stop.name)));

  return scored.slice(0, limit).map(({ stop }) => ({
    id: stop._id ?? stop.code ?? stop.name,
    label: stop.name,
    secondaryText: [stop.city, stop.mandal, stop.district].filter(Boolean).join(' · '),
    source: 'apsrtc-stop',
    stopCode: stop.code ?? null,
    lat: Number.isFinite(stop.location?.lat) ? stop.location.lat : null,
    lng: Number.isFinite(stop.location?.lng) ? stop.location.lng : null,
    isHub: Boolean(stop.isHub),
    stop,
  }));
}

export default function PlaceAutocomplete({
  value = '',
  onChange,
  onSelect,
  stops = [],
  userLocation = null,
  placeholder = 'Search bus station, town, or landmark',
  id,
  name,
  ariaLabel,
  required = false,
  disabled = false,
  className = '',
  maxResults = 8,
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const containerRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [remoteItems, setRemoteItems] = useState([]);
  const [loadingRemote, setLoadingRemote] = useState(false);

  const localItems = useMemo(
    () => rankLocalStops(stops, value, maxResults),
    [stops, value, maxResults],
  );

  const items = useMemo(() => {
    const merged = [...localItems];
    const seen = new Set(merged.map((item) => item.label.toLowerCase()));
    for (const item of remoteItems) {
      if (merged.length >= maxResults) break;
      const key = String(item.label ?? '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged.slice(0, maxResults);
  }, [localItems, remoteItems, maxResults]);

  useEffect(() => {
    const query = String(value ?? '').trim();
    if (!open || query.length < 2) {
      setRemoteItems([]);
      return undefined;
    }

    let alive = true;
    const timer = window.setTimeout(async () => {
      setLoadingRemote(true);
      try {
        const params = { q: query, limit: maxResults };
        if (Number.isFinite(userLocation?.lat) && Number.isFinite(userLocation?.lng)) {
          params.lat = userLocation.lat;
          params.lng = userLocation.lng;
        }
        const payload = await searchPlaces(params);
        if (alive) {
          const list = Array.isArray(payload?.data) ? payload.data : [];
          setRemoteItems(list);
        }
      } catch {
        if (alive) setRemoteItems([]);
      } finally {
        if (alive) setLoadingRemote(false);
      }
    }, 220);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [value, open, userLocation?.lat, userLocation?.lng, maxResults]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  async function pickItem(item) {
    const label = item.label || item.fullText || '';
    onChange?.(label);
    setOpen(false);
    setActiveIndex(-1);

    let resolved = {
      label,
      source: item.source ?? 'apsrtc-stop',
      stop: item.stop ?? null,
      stopCode: item.stopCode ?? null,
      lat: Number.isFinite(item.lat) ? item.lat : null,
      lng: Number.isFinite(item.lng) ? item.lng : null,
      placeId: item.placeId ?? null,
      secondaryText: item.secondaryText ?? '',
    };

    if (item.source === 'google-places' && item.placeId && (resolved.lat == null || resolved.lng == null)) {
      try {
        const details = await apiRequest(`/maps/places/${encodeURIComponent(item.placeId)}`);
        if (details?.data) {
          resolved = {
            ...resolved,
            lat: Number.isFinite(details.data.lat) ? details.data.lat : null,
            lng: Number.isFinite(details.data.lng) ? details.data.lng : null,
            formattedAddress: details.data.formattedAddress ?? '',
          };
        }
      } catch {
        // Keep prediction label & placeId even if details lookup fails.
      }
    }

    onSelect?.(resolved);
  }

  function handleKeyDown(event) {
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open || !items.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? items.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0 && items[activeIndex]) {
      event.preventDefault();
      void pickItem(items[activeIndex]);
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div
      ref={containerRef}
      className={`place-autocomplete ${className}`.trim()}
      style={{ position: 'relative', width: '100%' }}
    >
      <input
        id={inputId}
        name={name}
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        aria-autocomplete="list"
        aria-expanded={open && items.length > 0}
        aria-controls={listboxId}
        role="combobox"
        autoComplete="off"
        required={required}
        disabled={disabled}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          onChange?.(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        style={{ width: '100%' }}
      />

      {open && (items.length > 0 || loadingRemote) && (
        <ul
          id={listboxId}
          role="listbox"
          className="place-autocomplete-menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 40,
            margin: 0,
            padding: '4px',
            listStyle: 'none',
            background: '#ffffff',
            border: '1px solid #dce6ea',
            borderRadius: '10px',
            boxShadow: '0 12px 26px rgba(20, 47, 64, 0.14)',
            maxHeight: '260px',
            overflowY: 'auto',
          }}
        >
          {items.map((item, idx) => {
            const isSelected = idx === activeIndex;
            const isGoogle = item.source === 'google-places';
            return (
              <li
                key={`${item.source}-${item.id ?? item.label}-${idx}`}
                role="option"
                aria-selected={isSelected}
                className="place-autocomplete-option"
                onMouseDown={(event) => {
                  event.preventDefault();
                  void pickItem(item);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '7px',
                  cursor: 'pointer',
                  background: isSelected ? '#e9f6f3' : 'transparent',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  {isGoogle ? (
                    <Navigation size={14} style={{ flex: 'none', color: '#3478d4' }} />
                  ) : (
                    <MapPin size={14} style={{ flex: 'none', color: '#0d9584' }} />
                  )}
                  <span style={{ display: 'grid', minWidth: 0 }}>
                    <strong style={{ fontSize: '12px', color: '#172b37', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.label}
                    </strong>
                    {item.secondaryText && (
                      <small style={{ fontSize: '10px', color: '#6b7d85', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {item.secondaryText}
                      </small>
                    )}
                  </span>
                </span>
                <span
                  style={{
                    flex: 'none',
                    fontSize: '9px',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '999px',
                    background: isGoogle ? '#edf2fc' : '#e7f6f3',
                    color: isGoogle ? '#3478d4' : '#087f73',
                  }}
                >
                  {isGoogle ? 'Place' : item.isHub ? 'Hub' : 'Stop'}
                </span>
              </li>
            );
          })}
          {loadingRemote && !items.length && (
            <li style={{ padding: '8px 10px', fontSize: '11px', color: '#6b7d85' }}>Searching places...</li>
          )}
        </ul>
      )}
    </div>
  );
}
