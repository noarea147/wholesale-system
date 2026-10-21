import type { Location } from "@prisma/client";
import type { OpeningHours } from "../dispatch/opening-hours.js";

export interface LocationDto {
  id: string;
  type: Location["type"];
  name: string;
  code: string;
  phone: string | null;
  address: { line: string; city: string; country: string };
  coordinates: { latitude: number; longitude: number } | null;
  sellsOnline: boolean;
  deliveryRadiusKm: number | null;
  /** null = always open. */
  openingHours: OpeningHours | null;
  status: Location["status"];
}

export function toLocationDto(location: Location): LocationDto {
  return {
    id: location.id,
    type: location.type,
    name: location.name,
    code: location.code,
    phone: location.phone,
    address: { line: location.addressLine, city: location.city, country: location.country },
    coordinates:
      location.latitude === null || location.longitude === null
        ? null
        : { latitude: location.latitude, longitude: location.longitude },
    sellsOnline: location.sellsOnline,
    deliveryRadiusKm: location.deliveryRadiusKm,
    openingHours: location.openingHours as OpeningHours | null, // validated by openingHoursSchema on every write
    status: location.status,
  };
}
