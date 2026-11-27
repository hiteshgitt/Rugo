import * as Location from 'expo-location';

/** Where the phone says the caller is: area, city and PIN code only, worked out on the phone. */
export interface Place {
  area?: string;
  city?: string;
  pinCode?: string;
}

const short = (value: string | null | undefined) => {
  const v = value?.trim();
  return v ? v.slice(0, 60) : undefined;
};

/**
 * Asks for location once (never again if refused) and turns the position into an area, city and PIN code on the
 * device. The exact coordinates never leave the phone. Returns null whenever anything is unavailable.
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
    return Object.keys(place).length ? place : null;
  } catch {
    return null;
  }
}
