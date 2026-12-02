import * as Location from 'expo-location';

/** Where the phone says the caller is: area, city and PIN code only, worked out on the phone. */
export interface Place {
  area?: string;
  city?: string;
  pinCode?: string;
  /** Rounded to about 1 km: ranks nearby results, never stored. */
  lat?: number;
  lng?: number;
}

const short = (value: string | null | undefined) => {
  const v = value?.trim();
  return v ? v.slice(0, 60) : undefined;
};

/**
 * Asks for location once (never again if refused) and turns the position into an area, city and PIN code on the
 * device, plus a position rounded to about 1 km for ranking nearby results. The exact position never leaves the
 * phone. Returns null whenever anything is unavailable.
 */
export async function currentPlace(): Promise<Place | null> {
  try {
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted && permission.canAskAgain && permission.status === 'undetermined')
      permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const position =
      (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    const [address] = await Location.reverseGeocodeAsync({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
    });
    if (!address) return null;
    const pin = address.postalCode?.replace(/\s/g, '');
    const place: Place = {
      ...(short(address.district ?? address.subregion) ? { area: short(address.district ?? address.subregion) } : {}),
      ...(short(address.city) ? { city: short(address.city) } : {}),
      ...(pin && /^[1-9]\d{5}$/.test(pin) ? { pinCode: pin } : {}),
    };
    // About 1 km: enough to rank nearby shops, not enough to find a home.
    place.lat = Math.round(position.coords.latitude * 100) / 100;
    place.lng = Math.round(position.coords.longitude * 100) / 100;
    return place;
  } catch {
    return null;
  }
}
