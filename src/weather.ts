/**
 * weather.ts — fetch IP-based (or manually overridden) location +
 * Open-Meteo current weather. Requires INTERNET permission in
 * AndroidManifest.xml.
 */
import type {WeatherKind, LiveWeather} from './types';

const FALLBACK: LiveWeather = {
  city: 'PORTLAND, OR',
  tempF: 68,
  condition: 'Partly Cloudy',
  sunrise: '05:24',
  sunset: '21:04',
  lat: 45.5152,
  lon: -122.6784,
  locationAvailable: false,
  timezone: 'America/Los_Angeles',
};

// US state abbreviation -> full name, so a qualifier like "OR" can be
// matched against a geocoding result's admin1 ("Oregon") — Open-Meteo's
// own data only has full state/country names, not abbreviations.
const US_STATES: Record<string, string> = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california',
  co: 'colorado', ct: 'connecticut', de: 'delaware', fl: 'florida', ga: 'georgia',
  hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa',
  ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland',
  ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri',
  mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey',
  nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio',
  ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina',
  sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont',
  va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
};

interface GeoResult {
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
  country_code?: string;
}

// Picks the best candidate for an optional "State"/"Country" qualifier
// typed after a comma (e.g. "Milwaukie, OR" or "Paris, France") — matched
// against admin1/country/country_code, expanding US state abbreviations
// via US_STATES first since Open-Meteo's own data only has full names.
// Falls back to the first (most populous) result if there's no qualifier
// or nothing matches it.
function pickGeoResult(results: GeoResult[], qualifier: string): GeoResult | undefined {
  if (!qualifier) return results[0];
  const q = (US_STATES[qualifier] ?? qualifier).toLowerCase();
  const match = results.find(r =>
    r.admin1?.toLowerCase().includes(q) ||
    r.country?.toLowerCase().includes(q) ||
    r.country_code?.toLowerCase() === q,
  );
  return match ?? results[0];
}

// A handful of common country names -> ISO-2 code, for postal-code
// lookups where the qualifier is a full country name instead of a code
// (zippopotam.us needs an ISO-2 in its URL path, e.g. /us/97222).
const COUNTRY_CODES: Record<string, string> = {
  us: 'us', usa: 'us', 'united states': 'us',
  uk: 'gb', gb: 'gb', 'united kingdom': 'gb', britain: 'gb', 'great britain': 'gb',
  canada: 'ca', ca: 'ca',
  germany: 'de', de: 'de',
  france: 'fr', fr: 'fr',
  japan: 'jp', jp: 'jp',
  australia: 'au', au: 'au',
  mexico: 'mx', mx: 'mx',
  spain: 'es', es: 'es',
  italy: 'it', it: 'it',
};

interface ZippopotamHit {
  latitude: number;
  longitude: number;
  /** Resolved "PLACE NAME, STATE" (or just place name where no state
   * applies) — for display instead of the postcode itself. */
  city: string;
}

// Open-Meteo's own geocoding search is NOT a reliable postal-code lookup:
// confirmed directly against the live API that querying a bare US zip
// ("97222") returns ZERO US matches — it instead matches French Caribbean
// (Martinique) postal codes that happen to share the same digits, since
// France's overseas-department codes also start with 97xxx. That's a
// silent WRONG-country match, worse than an outright failure. So postal
// codes are looked up via zippopotam.us instead (a dedicated, free,
// no-key postal-code API) whenever the input looks like a postcode
// (contains a digit, no more than ~10 chars). Needs a country: an
// explicit 2-letter/full-name qualifier after a comma, or "us" by default
// (no qualifier) since that's the common case.
async function tryPostcode(code: string, qualifier: string): Promise<ZippopotamHit | null> {
  if (!/\d/.test(code) || code.length > 10) return null;
  const q = qualifier.toLowerCase();
  const countryCode = q.length === 2 ? q : COUNTRY_CODES[q] ?? 'us';
  try {
    const res = await fetch(`https://api.zippopotam.us/${countryCode}/${encodeURIComponent(code)}`);
    if (!res.ok) return null;
    const data = await res.json();
    const place = data.places?.[0];
    if (!place) return null;
    const stateAbbr = place['state abbreviation'];
    return {
      latitude: parseFloat(place.latitude),
      longitude: parseFloat(place.longitude),
      city: `${place['place name']}${stateAbbr ? ', ' + stateAbbr : ''}`.toUpperCase(),
    };
  } catch {
    return null;
  }
}

// manualLocation, when non-empty, replaces the IP geolocation step
// entirely — geocoded via Open-Meteo's own geocoding API (same provider
// as the weather call below) instead of get.geojs.io, so both the
// displayed city and the actual weather/sunrise/sunset reflect wherever
// was typed in, not wherever the IP address happens to resolve to.
//
// Open-Meteo's geocoding search is a fairly literal name matcher — a
// query like "Milwaukie, OR" or even "London, UK" returns ZERO results
// (confirmed directly against the live API), while the bare city name
// alone ("Milwaukie", "London") works. So anything after a comma is
// treated as a State/Country QUALIFIER for picking the right result out
// of several candidates (see pickGeoResult), not passed to the search
// itself.
export async function fetchLive(manualLocation?: string): Promise<LiveWeather> {
  try {
    let lat: number;
    let lon: number;
    let city: string;
    const manual = manualLocation?.trim();
    if (manual) {
      const commaIdx = manual.indexOf(',');
      const cityQuery = commaIdx >= 0 ? manual.slice(0, commaIdx).trim() : manual;
      const qualifier = commaIdx >= 0 ? manual.slice(commaIdx + 1).trim() : '';

      const postcodeHit = await tryPostcode(cityQuery, qualifier);
      if (postcodeHit) {
        lat = postcodeHit.latitude;
        lon = postcodeHit.longitude;
        city = postcodeHit.city; // resolved place name, not the raw postcode
      } else {
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityQuery)}&count=10`;
        const geoRes = await fetch(geoUrl).then(r => r.json());
        const hit = pickGeoResult(geoRes.results ?? [], qualifier);
        if (!hit) {
          throw new Error(`No geocoding match for manual location "${manual}"`);
        }
        lat = hit.latitude;
        lon = hit.longitude;
        city = manual.toUpperCase();
      }
    } else {
      const geo = await fetch('https://get.geojs.io/v1/ip/geo.json').then(r =>
        r.json(),
      );
      lat = parseFloat(geo.latitude);
      lon = parseFloat(geo.longitude);
      city = `${(geo.city || 'Unknown').toUpperCase()}${
        geo.region ? ', ' + geo.region.toUpperCase() : ''
      }`;
    }

    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,weathercode&daily=sunrise,sunset` +
      `&temperature_unit=fahrenheit&timezone=auto&forecast_days=1`;
    const wx = await fetch(url).then(r => r.json());

    const tempF = Math.round(wx.current.temperature_2m);
    const condition = wmoLabel(wx.current.weathercode);
    const sunrise =
      (wx.daily.sunrise?.[0] || '').split('T')[1]?.slice(0, 5) ||
      FALLBACK.sunrise;
    const sunset =
      (wx.daily.sunset?.[0] || '').split('T')[1]?.slice(0, 5) ||
      FALLBACK.sunset;
    const timezone = wx.timezone || FALLBACK.timezone;

    return {city, tempF, condition, sunrise, sunset, lat, lon, locationAvailable: true, timezone};
  } catch (e) {
    console.warn('[plugin] weather fetch failed, using fallback', e);
    return FALLBACK;
  }
}

function wmoLabel(code: number): WeatherKind {
  if (code === 0) return 'Sunny';
  if (code <= 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 49) return 'Foggy';
  if (code <= 55) return 'Drizzle';
  if (code <= 65) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  return 'Stormy';
}
