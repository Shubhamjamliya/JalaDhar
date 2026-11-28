import { useContext } from "react";
import { GoogleMapsCtx } from "../contexts/googleMapsCtx";

export function useGoogleMaps() {
  return useContext(GoogleMapsCtx);
}
