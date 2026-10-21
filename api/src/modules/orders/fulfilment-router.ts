import { distanceMeters, type Coordinates } from "../../lib/geo.js";

export interface RoutableLocation {
  id: string;
  latitude: number | null;
  longitude: number | null;
  deliveryRadiusKm: number | null;
}

/**
 * Picks where a delivery is sent from. Shared by checkout (first assignment) and dispatch
 * (re-routing), so both apply exactly the same rules:
 *   - the location must reach the address (its delivery radius, if it has one);
 *   - the nearest one wins; locations without coordinates come last (they cannot be ranked).
 * Input locations are already known to have every line in stock.
 */
export function rankForDelivery<T extends RoutableLocation>(locations: T[], destination: Coordinates): T[] {
  const withDistance = locations.map((location) => ({
    location,
    meters:
      location.latitude === null || location.longitude === null
        ? Number.POSITIVE_INFINITY
        : distanceMeters(destination, { latitude: location.latitude, longitude: location.longitude }),
  }));

  return withDistance
    .filter(({ location, meters }) => location.deliveryRadiusKm === null || meters <= location.deliveryRadiusKm * 1000)
    .sort((a, b) => a.meters - b.meters)
    .map(({ location }) => location);
}
