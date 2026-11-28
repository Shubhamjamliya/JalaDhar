import { useJsApiLoader } from "@react-google-maps/api";
import { GoogleMapsCtx } from "./googleMapsCtx";

const LIBRARIES = ["places"];

export function GoogleMapsProvider({ children }) {
  const { isLoaded, loadError } = useJsApiLoader({
    id: "google-map-script",
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "",
    libraries: LIBRARIES,
  });

  return (
    <GoogleMapsCtx.Provider value={{ isLoaded, loadError }}>
      {children}
    </GoogleMapsCtx.Provider>
  );
}
