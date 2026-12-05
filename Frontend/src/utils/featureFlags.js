// City/zone matching is switched off in favour of expert service radius.
// Set VITE_CITY_ZONE_MATCHING_ENABLED=true together with CITY_ZONE_MATCHING_ENABLED=true
// on the backend to go back to zones; both sides must agree.
export const CITY_ZONE_MATCHING_ENABLED = import.meta.env.VITE_CITY_ZONE_MATCHING_ENABLED === "true";
