import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { GoogleMap, Polygon, Polyline, Marker } from "@react-google-maps/api";
import { useGoogleMaps } from "../../../hooks/useGoogleMaps";
import {
  IoMapOutline,
  IoArrowBackOutline,
  IoLocateOutline,
  IoArrowUndoOutline,
  IoShieldCheckmarkOutline,
  IoGlobeOutline,
  IoCheckmarkCircleOutline,
  IoShapesOutline,
  IoWarningOutline,
  IoChevronDownOutline,
  IoLockClosedOutline,
} from "react-icons/io5";
import {
  adminGetZones,
  adminGetZoneById,
  adminCreateZone,
  adminUpdateZone,
  adminGetStates,
  adminGetCities,
  adminGetCityBoundary,
  detectZone,
} from "../../../services/zoneApi";
import PlaceAutocompleteInput from "../../../components/PlaceAutocompleteInput";
import { extractAddressComponents, isPointInPolygon, findOverlappingZones } from "../../../utils/geoZoneUtils";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import CustomDropdown from "../../shared/components/CustomDropdown";
import { getDistrictsList } from "../../../utils/indianStatesDistricts";

const DEFAULT_CENTER = { lat: 17.385, lng: 78.4867 };
const ZONE_COLORS = ["#2563EB", "#059669", "#7C3AED", "#D97706", "#DC2626", "#0891B2"];

const EMPTY_FORM = {
  name: "",
  displayName: "",
  country: "India",
  state: "",
  stateId: "",
  district: "",
  city: "",
  cityId: "",
  unit: "km",
  priority: 0,
  allowOverlap: false,
  color: "#2563EB",
  isActive: true,
  coordinates: [],
};

export default function AdminZoneEditor() {
  const { zoneId } = useParams();
  const isEditMode = Boolean(zoneId);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);
  const { isLoaded } = useGoogleMaps();

  const [form, setForm] = useState(EMPTY_FORM);
  const [existingZones, setExistingZones] = useState([]);
  const [statesList, setStatesList] = useState([]);
  const [citiesList, setCitiesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [isDrawMode, setIsDrawMode] = useState(!isEditMode);
  const [mapCenter, setMapCenter] = useState(DEFAULT_CENTER);
  const [mapZoom, setMapZoom] = useState(6);
  const [searchText, setSearchText] = useState("");
  const [testCoords, setTestCoords] = useState({ lat: "", lng: "" });
  const [testResult, setTestResult] = useState(null);
  const [cityBoundary, setCityBoundary] = useState({ found: false, boundary: [], bounds: null, displayName: "" });
  const [loadingBoundary, setLoadingBoundary] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const hasLocationSelected = Boolean((form.stateId || form.state) && (form.cityId || form.city));
  const canDrawOnMap = hasLocationSelected || isEditMode;

  const mapRef = useRef(null);
  const polygonRef = useRef(null);
  const skipInitialBoundsFitRef = useRef(isEditMode);

  const fitMapToBounds = useCallback((bounds) => {
    if (!bounds || !mapRef.current || !window.google?.maps) return;
    mapRef.current.fitBounds(bounds, 36);
  }, []);

  const fitMapToPolygon = useCallback((points) => {
    if (!Array.isArray(points) || points.length === 0 || !mapRef.current || !window.google?.maps) return;
    const gBounds = new window.google.maps.LatLngBounds();
    points.forEach((pt) => gBounds.extend({ lat: Number(pt.lat), lng: Number(pt.lng) }));
    mapRef.current.fitBounds(gBounds, 40);
  }, []);

  const centerMapOnPlace = useCallback((placeQuery) => {
    if (!placeQuery || !window.google?.maps?.Geocoder) return;
    const geocoder = new window.google.maps.Geocoder();
    geocoder.geocode({ address: placeQuery }, (results, status) => {
      if (status === "OK" && results?.[0]?.geometry) {
        const geom = results[0].geometry;
        if (mapRef.current && (geom.bounds || geom.viewport)) {
          mapRef.current.fitBounds(geom.bounds || geom.viewport, 36);
        } else if (geom.location) {
          setMapCenter({ lat: geom.location.lat(), lng: geom.location.lng() });
          setMapZoom(11);
        }
      }
    });
  }, []);

  const initialCityId = searchParams.get("cityId");

  useEffect(() => {
    let active = true;
    const requests = [
      adminGetStates(),
      adminGetCities(),
      adminGetZones(),
      isEditMode ? adminGetZoneById(zoneId) : Promise.resolve(null),
    ];

    Promise.all(requests)
      .then(([statesRes, citiesRes, zonesRes, zoneDetailRes]) => {
        if (!active) return;
        const loadedStates = statesRes?.success ? statesRes.data?.states || [] : [];
        const loadedCities = citiesRes?.success ? citiesRes.data?.cities || [] : [];
        const loadedZones = zonesRes?.success ? zonesRes.data?.zones || [] : [];

        setStatesList(loadedStates);
        setCitiesList(loadedCities);
        setExistingZones(loadedZones);

        if (isEditMode) {
          const z = zoneDetailRes?.data?.zone;
          if (!z) {
            toastRef.current.showError("Service zone not found");
            navigate("/admin/zones");
            return;
          }
          const matchedState = loadedStates.find(
            (s) => s._id === z.stateId || (z.state && s.name.toLowerCase() === z.state.toLowerCase())
          );
          const matchedCity = loadedCities.find(
            (c) => c._id === z.cityId || (z.city && c.name.toLowerCase() === z.city.toLowerCase())
          );

          setForm({
            name: z.name || "",
            displayName: z.displayName || "",
            country: z.country || "India",
            state: z.state || matchedState?.name || "",
            stateId: z.stateId || matchedState?._id || "",
            district: z.district || "",
            city: z.city || matchedCity?.name || "",
            cityId: z.cityId || matchedCity?._id || "",
            unit: z.unit || "km",
            priority: z.priority || 0,
            allowOverlap: Boolean(z.allowOverlap),
            color: z.color || "#2563EB",
            isActive: z.isActive !== false,
            coordinates: Array.isArray(z.coordinates) ? z.coordinates : [],
          });

          if (z.coordinates?.length > 0) {
            const avgLat = z.coordinates.reduce((s, p) => s + p.lat, 0) / z.coordinates.length;
            const avgLng = z.coordinates.reduce((s, p) => s + p.lng, 0) / z.coordinates.length;
            setMapCenter({ lat: avgLat, lng: avgLng });
            setMapZoom(11);
          }
        } else if (initialCityId) {
          const targetCity = loadedCities.find((c) => c._id === initialCityId);
          if (targetCity) {
            const stId = targetCity.stateId?._id || targetCity.stateId || "";
            const stName = targetCity.stateName || targetCity.stateId?.name || "";
            setForm((prev) => ({
              ...prev,
              stateId: stId,
              state: stName,
              cityId: targetCity._id,
              city: targetCity.name,
              country: targetCity.country || "India",
              name: `${targetCity.name} Zone`,
              displayName: targetCity.name,
            }));
          }
        }
      })
      .catch((err) => {
        if (active) handleApiError(err, "Failed to load zone editor data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [zoneId, isEditMode, initialCityId, navigate]);

  // Fetch city/district boundary polygon whenever selected city/state changes
  useEffect(() => {
    const cityName = form.city?.trim();
    if (!cityName) {
      return;
    }

    let active = true;
    Promise.resolve()
      .then(() => {
        if (active) setLoadingBoundary(true);
        return adminGetCityBoundary({
          city: cityName,
          state: form.state || "",
          country: form.country || "India",
        });
      })
      .then((res) => {
        if (!active) return;
        const data = res?.success ? res.data : null;
        if (data?.found && Array.isArray(data.boundary) && data.boundary.length >= 3) {
          setCityBoundary(data);
          if (!skipInitialBoundsFitRef.current && data.bounds) {
            fitMapToBounds(data.bounds);
          }
          skipInitialBoundsFitRef.current = false;
        } else {
          setCityBoundary({ found: false, boundary: [], bounds: null, displayName: "" });
          if (!skipInitialBoundsFitRef.current && isLoaded) {
            centerMapOnPlace(`${cityName}, ${form.state || ""}, ${form.country || "India"}`);
          }
          skipInitialBoundsFitRef.current = false;
        }
      })
      .catch(() => {
        if (active) setCityBoundary({ found: false, boundary: [], bounds: null, displayName: "" });
      })
      .finally(() => {
        if (active) setLoadingBoundary(false);
      });

    return () => {
      active = false;
    };
  }, [form.city, form.state, form.country, isLoaded, fitMapToBounds, centerMapOnPlace]);

  const handleMapLoad = (map) => {
    mapRef.current = map;
    if (isEditMode && form.coordinates.length >= 3) {
      fitMapToPolygon(form.coordinates);
    } else if (cityBoundary.found && cityBoundary.bounds) {
      fitMapToBounds(cityBoundary.bounds);
    } else if (form.city && isLoaded) {
      centerMapOnPlace(`${form.city}, ${form.state || ""}, ${form.country || "India"}`);
    }
  };

  const handleMapClick = (e) => {
    if (!canDrawOnMap) {
      toast.showInfo("Please select a State and City first before drawing on the map.");
      return;
    }
    if (!isDrawMode || !e?.latLng) return;
    const lat = Number(e.latLng.lat().toFixed(6));
    const lng = Number(e.latLng.lng().toFixed(6));
    setForm((prev) => ({
      ...prev,
      coordinates: [...prev.coordinates, { lat, lng }],
    }));
  };

  const syncPolygonFromMap = useCallback(() => {
    if (!polygonRef.current) return;
    const path = polygonRef.current.getPath();
    if (!path) return;
    const updated = [];
    for (let i = 0; i < path.getLength(); i++) {
      const pt = path.getAt(i);
      updated.push({
        lat: Number(pt.lat().toFixed(6)),
        lng: Number(pt.lng().toFixed(6)),
      });
    }
    setForm((prev) => ({ ...prev, coordinates: updated }));
  }, []);

  const handlePlaceSelect = (placeData) => {
    if (!placeData?.lat || !placeData?.lng) return;
    const comps = extractAddressComponents(placeData.addressComponents);
    setMapCenter({ lat: placeData.lat, lng: placeData.lng });
    setMapZoom(11);
    setSearchText(placeData.formattedAddress || "");

    const cityName = comps.city || comps.district || "";
    const stateName = comps.state || "";
    const matchedState = statesList.find((s) => stateName && s.name.toLowerCase() === stateName.toLowerCase());
    const matchedCity = citiesList.find(
      (c) =>
        cityName &&
        c.name.toLowerCase() === cityName.toLowerCase() &&
        (!matchedState || (c.stateId?._id || c.stateId) === matchedState._id)
    );

    setForm((prev) => ({
      ...prev,
      state: prev.state || matchedState?.name || stateName,
      stateId: prev.stateId || matchedState?._id || "",
      district: prev.district || comps.district || "",
      city: prev.city || matchedCity?.name || cityName,
      cityId: prev.cityId || matchedCity?._id || "",
      country: prev.country || comps.country || "India",
      displayName: prev.displayName || placeData.formattedAddress?.split(",")[0] || "",
      name: prev.name || (cityName ? `${cityName} Zone` : ""),
    }));
  };

  const handleUndoPoint = () => {
    setForm((prev) => ({
      ...prev,
      coordinates: prev.coordinates.slice(0, -1),
    }));
  };

  const handleClearPolygon = () => {
    setForm((prev) => ({ ...prev, coordinates: [] }));
    setIsDrawMode(true);
  };

  const handleUseCityBoundary = () => {
    if (!cityBoundary.found || cityBoundary.boundary.length < 3) return;
    setForm((prev) => ({
      ...prev,
      coordinates: cityBoundary.boundary,
    }));
    setIsDrawMode(false);
    if (cityBoundary.bounds) fitMapToBounds(cityBoundary.bounds);
    toast.showSuccess(`Loaded ${form.city || "city"} boundary (${cityBoundary.boundary.length} points). Drag vertices to refine.`);
  };

  // Non-blocking soft check: count vertices extending outside selected city outline
  const outsideBoundaryCount =
    cityBoundary.found && cityBoundary.boundary.length >= 3
      ? form.coordinates.filter((pt) => !isPointInPolygon(pt.lat, pt.lng, cityBoundary.boundary)).length
      : 0;

  // Live overlap detection against existing active zones
  const overlappingZones =
    form.coordinates.length >= 3
      ? findOverlappingZones(
          form.coordinates,
          existingZones.filter((z) => z.isActive !== false),
          zoneId
        )
      : [];
  const hasBlockingOverlap = Boolean(form.isActive) && overlappingZones.length > 0 && !form.allowOverlap;

  const handleTestDetection = async () => {
    const lat = parseFloat(testCoords.lat);
    const lng = parseFloat(testCoords.lng);
    if (isNaN(lat) || isNaN(lng)) {
      toast.showError("Enter valid latitude and longitude");
      return;
    }
    try {
      const res = await detectZone(lat, lng);
      if (res.success) {
        setTestResult(res.data);
        setMapCenter({ lat, lng });
        setMapZoom(11);
      }
    } catch (err) {
      handleApiError(err, "Detection check failed");
    }
  };

  const handleSaveZone = async (e) => {
    e.preventDefault();
    if (!form.stateId && !form.state) {
      toast.showError("Please select a State");
      return;
    }
    if (!form.cityId && !form.city) {
      toast.showError("Please select a City");
      return;
    }
    if (!form.name.trim()) {
      toast.showError("Zone name is required");
      return;
    }
    if (!Array.isArray(form.coordinates) || form.coordinates.length < 3) {
      toast.showError("Please draw at least 3 polygon points on the map");
      return;
    }
    if (hasBlockingOverlap) {
      const names = overlappingZones.map((z) => z.displayName || z.name).join(", ");
      toast.showError(`Polygon overlaps with ${names}. Adjust boundaries or enable "Allow intentional overlap".`);
      return;
    }

    try {
      setSaving(true);
      if (isEditMode) {
        const res = await adminUpdateZone(zoneId, form);
        if (res.success) {
          toast.showSuccess("Service zone updated successfully");
          navigate("/admin/zones");
        }
      } else {
        const res = await adminCreateZone(form);
        if (res.success) {
          toast.showSuccess("Service zone created successfully");
          navigate("/admin/zones");
        }
      }
    } catch (err) {
      handleApiError(err, "Failed to save service zone");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 flex justify-center bg-white rounded-2xl border border-slate-200/80">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <button
              type="button"
              onClick={() => navigate("/admin/zones")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition-colors"
            >
              <IoArrowBackOutline />
              Back to Zones List
            </button>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <IoMapOutline className="text-blue-600" />
            {isEditMode ? `Edit Zone: ${form.name || "Service Zone"}` : "Add New Service Zone"}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {isEditMode
              ? "Adjust boundary vertices on the map or update city & configuration details."
              : "Select the State & City, jump the map if needed, and click at least 3 points to draw the service polygon."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/locations"
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-sm font-semibold transition-colors"
          >
            <IoGlobeOutline className="text-base" />
            States &amp; Cities
          </Link>
        </div>
      </div>

      {/* Main Editor Grid: Map + Form */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Interactive Map Column */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
            <div className="flex-1">
              <PlaceAutocompleteInput
                onPlaceSelect={handlePlaceSelect}
                disabled={!canDrawOnMap}
                placeholder={canDrawOnMap ? "Jump map to area or landmark inside city..." : "Select State & City first..."}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 outline-none disabled:bg-slate-50 disabled:text-slate-400"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canDrawOnMap}
                onClick={() => setIsDrawMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  isDrawMode && canDrawOnMap
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                <IoLocateOutline />
                {isDrawMode && canDrawOnMap ? "Drawing: Click Map" : "Enable Draw Mode"}
              </button>
              <button
                type="button"
                onClick={handleUndoPoint}
                disabled={form.coordinates.length === 0}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <IoArrowUndoOutline />
                Undo
              </button>
              <button
                type="button"
                onClick={handleClearPolygon}
                disabled={form.coordinates.length === 0}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
              >
                Clear ({form.coordinates.length})
              </button>
              {cityBoundary.found && cityBoundary.boundary.length >= 3 && (
                <button
                  type="button"
                  onClick={handleUseCityBoundary}
                  title={`Auto-fill polygon using ${form.city} boundary`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
                >
                  <IoShapesOutline />
                  Use City Boundary
                </button>
              )}
            </div>
          </div>

          {/* City boundary & overlap status strip */}
          {(loadingBoundary || cityBoundary.found || outsideBoundaryCount > 0 || overlappingZones.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
              {loadingBoundary ? (
                <span className="text-slate-500">Fetching {form.city} boundary outline...</span>
              ) : cityBoundary.found ? (
                <span className="text-indigo-700 font-medium flex items-center gap-2">
                  <span className="inline-block w-5 border-t-2 border-dashed border-indigo-600" />
                  Dashed border: <strong>{form.city}</strong> reference boundary (soft guide)
                </span>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {outsideBoundaryCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                    <IoWarningOutline />
                    {outsideBoundaryCount} point{outsideBoundaryCount > 1 ? "s" : ""} outside {form.city} outline
                  </span>
                )}
                {overlappingZones.length > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold ${
                      hasBlockingOverlap
                        ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    <IoWarningOutline />
                    {hasBlockingOverlap ? "Overlaps with: " : "Intentional overlap with: "}
                    {overlappingZones.map((z) => z.displayName || z.name).join(", ")}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="h-[520px] rounded-xl overflow-hidden border border-slate-200 bg-slate-50 relative">
            {!canDrawOnMap && isLoaded && (
              <div className="absolute inset-0 z-20 bg-slate-900/25 backdrop-blur-[2px] flex items-center justify-center p-6">
                <div className="bg-white rounded-2xl shadow-xl border border-slate-200 px-6 py-5 max-w-sm text-center space-y-2">
                  <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-lg">
                    <IoLockClosedOutline />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">Select State &amp; City First</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Choose a State and City on the right panel. The map will automatically zoom into that city and unlock polygon drawing.
                  </p>
                </div>
              </div>
            )}
            {isLoaded ? (
              <GoogleMap
                mapContainerStyle={{ width: "100%", height: "100%" }}
                center={mapCenter}
                zoom={mapZoom}
                onLoad={handleMapLoad}
                onClick={handleMapClick}
                options={{
                  streetViewControl: false,
                  mapTypeControl: true,
                  fullscreenControl: true,
                  clickableIcons: false,
                }}
              >
                {/* Selected city/district dashed boundary outline (soft visual reference) */}
                {cityBoundary.found && cityBoundary.boundary.length >= 3 && (
                  <>
                    <Polygon
                      paths={cityBoundary.boundary}
                      options={{
                        fillColor: "#4F46E5",
                        fillOpacity: 0.05,
                        strokeOpacity: 0,
                        clickable: false,
                        zIndex: 1,
                      }}
                    />
                    <Polyline
                      path={[...cityBoundary.boundary, cityBoundary.boundary[0]]}
                      options={{
                        strokeOpacity: 0,
                        clickable: false,
                        zIndex: 2,
                        icons: [
                          {
                            icon: {
                              path: "M 0,-1 0,1",
                              strokeOpacity: 0.85,
                              strokeColor: "#4F46E5",
                              scale: 2.5,
                            },
                            offset: "0",
                            repeat: "12px",
                          },
                        ],
                      }}
                    />
                  </>
                )}

                {/* Neighboring zones rendered as backdrop; highlight intersecting zones in crimson */}
                {existingZones
                  .filter((z) => z._id !== zoneId && z.coordinates?.length >= 3)
                  .map((z) => {
                    const isConflict = overlappingZones.some((ov) => ov._id === z._id);
                    return (
                      <Polygon
                        key={z._id}
                        paths={z.coordinates}
                        options={{
                          fillColor: isConflict ? "#DC2626" : z.isActive ? z.color || "#2563EB" : "#94A3B8",
                          fillOpacity: isConflict ? 0.24 : 0.12,
                          strokeColor: isConflict ? "#DC2626" : z.isActive ? z.color || "#2563EB" : "#64748B",
                          strokeWeight: isConflict ? 2.5 : 1.5,
                          clickable: false,
                        }}
                      />
                    );
                  })}

                {/* Active editable polygon */}
                {form.coordinates.length >= 3 && (
                  <Polygon
                    paths={form.coordinates}
                    editable
                    draggable
                    onLoad={(poly) => { polygonRef.current = poly; }}
                    onUnmount={() => { polygonRef.current = null; }}
                    onMouseUp={syncPolygonFromMap}
                    onDragEnd={syncPolygonFromMap}
                    options={{
                      fillColor: hasBlockingOverlap ? "#DC2626" : form.color || "#2563EB",
                      fillOpacity: 0.28,
                      strokeColor: hasBlockingOverlap ? "#DC2626" : form.color || "#2563EB",
                      strokeWeight: 2.5,
                    }}
                  />
                )}

                {/* Vertex markers */}
                {form.coordinates.map((pt, idx) => (
                  <Marker
                    key={`${pt.lat}-${pt.lng}-${idx}`}
                    position={pt}
                    label={{
                      text: String(idx + 1),
                      color: "#FFFFFF",
                      fontSize: "11px",
                      fontWeight: "bold",
                    }}
                  />
                ))}

                {/* Test point marker */}
                {testResult && !isNaN(parseFloat(testCoords.lat)) && !isNaN(parseFloat(testCoords.lng)) && (
                  <Marker
                    position={{ lat: parseFloat(testCoords.lat), lng: parseFloat(testCoords.lng) }}
                    title={`Test Point: ${testResult.status}`}
                  />
                )}
              </GoogleMap>
            ) : (
              <div className="flex items-center justify-center h-full text-sm text-slate-400">
                Loading Google Maps...
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 flex items-center justify-between">
            <span>
              Click on the map to add boundary points (minimum 3). Drag any vertex on a closed polygon to refine it.
            </span>
            <span className="font-semibold text-slate-700">
              Points: {form.coordinates.length} {form.coordinates.length >= 3 ? "✓ Ready" : "(Need at least 3)"}
            </span>
          </p>

          {/* Point-in-Zone Diagnostic Bar */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
              <IoShieldCheckmarkOutline className="text-blue-600" />
              Test Coordinates:
            </span>
            <input
              type="number"
              step="any"
              placeholder="Lat (e.g. 17.385)"
              value={testCoords.lat}
              onChange={(e) => setTestCoords((p) => ({ ...p, lat: e.target.value }))}
              className="w-36 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              step="any"
              placeholder="Lng (e.g. 78.486)"
              value={testCoords.lng}
              onChange={(e) => setTestCoords((p) => ({ ...p, lng: e.target.value }))}
              className="w-36 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleTestDetection}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Detect
            </button>
            {testResult && (
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  testResult.status === "IN_SERVICE"
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                {testResult.status}
                {testResult.zone ? ` — ${testResult.zone.displayName || testResult.zone.name}` : ""}
              </span>
            )}
          </div>
        </div>

        {/* Zone Form Column */}
        <form
          onSubmit={handleSaveZone}
          className="xl:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-lg font-bold text-slate-900">
              {isEditMode ? "Zone Configuration" : "New Zone Details"}
            </h2>
            <span className="text-xs text-slate-400">
              {existingZones.filter((z) => z._id !== zoneId).length} existing zones shown on map
            </span>
          </div>

          {(() => {
            const selSt = statesList.find((s) => s._id === form.stateId);
            const selCity = citiesList.find((c) => c._id === form.cityId);
            const parentPaused =
              (selSt && !selSt.isActive) ? `State "${selSt.name}" is Inactive` :
              (selCity && !selCity.isActive) ? `City "${selCity.name}" is Inactive` :
              null;
            if (!parentPaused || !form.isActive) return null;
            return (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 font-medium">
                Paused: {parentPaused}. This zone will not serve customers until its parent is active.
              </div>
            );
          })()}

          <div className="space-y-4">
            {/* Step 1: State */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  1. State <span className="text-rose-500">*</span>
                </label>
                <Link to="/admin/locations" className="text-[11px] font-semibold text-blue-600 hover:underline">
                  + Add State
                </Link>
              </div>
              <CustomDropdown
                size="sm"
                searchable
                searchPlaceholder="Search states..."
                placeholder="-- Select State --"
                value={form.stateId}
                onChange={(sid) => {
                  const stObj = statesList.find((s) => s._id === sid);
                  setCityBoundary({ found: false, boundary: [], bounds: null, displayName: "" });
                  setForm((p) => ({
                    ...p,
                    stateId: sid,
                    state: stObj?.name || "",
                    country: stObj?.country || p.country || "India",
                    cityId: "",
                    city: "",
                    coordinates: isEditMode ? p.coordinates : [],
                  }));
                }}
                options={[
                  { value: "", label: "-- Select State --" },
                  ...statesList.map((s) => ({
                    value: s._id,
                    label: s.name,
                    badge: !s.isActive ? "Inactive" : s.code || "",
                  })),
                ]}
              />
              {!form.stateId && form.state && (
                <p className="text-[11px] text-amber-600 mt-1">Legacy value: {form.state}</p>
              )}
            </div>

            {/* Step 2: City */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  2. City <span className="text-rose-500">*</span>
                </label>
                <Link to="/admin/locations" className="text-[11px] font-semibold text-blue-600 hover:underline">
                  + Add City
                </Link>
              </div>
              <CustomDropdown
                size="sm"
                searchable
                disabled={!form.stateId && !form.state}
                searchPlaceholder="Search cities..."
                placeholder={form.stateId || form.state ? "-- Select City --" : "Select a State first"}
                value={form.cityId}
                onChange={(cid) => {
                  const cObj = citiesList.find((c) => c._id === cid);
                  const stId = cObj?.stateId?._id || cObj?.stateId || form.stateId;
                  const stName = cObj?.stateName || cObj?.stateId?.name || form.state;
                  skipInitialBoundsFitRef.current = false;
                  if (!cObj?.name) {
                    setCityBoundary({ found: false, boundary: [], bounds: null, displayName: "" });
                  } else if (!isEditMode) {
                    setIsDrawMode(true);
                  }
                  setForm((p) => ({
                    ...p,
                    cityId: cid,
                    city: cObj?.name || "",
                    stateId: stId || "",
                    state: stName || "",
                    country: cObj?.country || p.country || "India",
                    name: p.name || (cObj?.name ? `${cObj.name} Zone` : ""),
                    displayName: p.displayName || cObj?.name || "",
                  }));
                }}
                options={[
                  { value: "", label: "-- Select City --" },
                  ...citiesList
                    .filter((c) => {
                      if (!form.stateId) return true;
                      const cStateId = c.stateId?._id || c.stateId;
                      return cStateId === form.stateId;
                    })
                    .map((c) => ({
                      value: c._id,
                      label: !form.stateId && c.stateName ? `${c.name} (${c.stateName})` : c.name,
                      badge: !c.isActive ? "Inactive" : undefined,
                    })),
                ]}
              />
              {!form.cityId && form.city && (
                <p className="text-[11px] text-amber-600 mt-1">Legacy value: {form.city}</p>
              )}
            </div>

            {/* Step 3: Zone Name */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                3. Zone Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Hyderabad Central Zone"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 outline-none"
              />
            </div>

            {/* Color + Active compact row */}
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Color:</span>
                {ZONE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, color: c }))}
                    className={`w-5 h-5 rounded-full border-2 ${
                      form.color === c ? "border-slate-900 scale-110" : "border-transparent"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Active Zone
              </label>
            </div>

            {/* Overlap alert & opt-in toggle when polygon crosses an active zone */}
            {(overlappingZones.length > 0 || form.allowOverlap) && (
              <div
                className={`rounded-xl border p-3 text-xs space-y-2 ${
                  hasBlockingOverlap
                    ? "bg-rose-50 border-rose-200 text-rose-800"
                    : "bg-amber-50 border-amber-200 text-amber-800"
                }`}
              >
                {overlappingZones.length > 0 && (
                  <p className="font-semibold">
                    Overlaps with existing zone:{" "}
                    {overlappingZones.map((z) => z.displayName || z.name).join(", ")}
                  </p>
                )}
                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={Boolean(form.allowOverlap)}
                    onChange={(e) => setForm((p) => ({ ...p, allowOverlap: e.target.checked }))}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Allow intentional overlap (nested sub-zone; resolved by Priority &amp; smaller area)
                </label>
              </div>
            )}

            {/* Collapsible Advanced Settings */}
            <div className="border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <span>Advanced Options (Optional)</span>
                <IoChevronDownOutline className={`transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
              </button>

              {showAdvanced && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Display / Service Location Name
                    </label>
                    <input
                      type="text"
                      placeholder="Defaults to Zone Name if left blank"
                      value={form.displayName}
                      onChange={(e) => setForm((p) => ({ ...p, displayName: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">District</label>
                    {form.state && getDistrictsList(form.state).length > 0 ? (
                      <CustomDropdown
                        size="sm"
                        searchable
                        searchPlaceholder="Search district..."
                        placeholder="-- Select District --"
                        value={form.district}
                        onChange={(val) => setForm((p) => ({ ...p, district: val }))}
                        options={[
                          { value: "", label: "-- None --" },
                          ...getDistrictsList(form.state).map((d) => ({ value: d, label: d })),
                        ]}
                      />
                    ) : (
                      <input
                        type="text"
                        placeholder="e.g. Hyderabad"
                        value={form.district}
                        onChange={(e) => setForm((p) => ({ ...p, district: e.target.value }))}
                        className="w-full h-10 rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:border-blue-500 outline-none"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Overlap Priority</label>
                    <input
                      type="number"
                      value={form.priority}
                      onChange={(e) => setForm((p) => ({ ...p, priority: Number(e.target.value) || 0 }))}
                      className="w-full h-10 rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Distance Unit</label>
                    <select
                      value={form.unit}
                      onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                      className="w-full h-10 rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:border-blue-500 outline-none bg-white"
                    >
                      <option value="km">Kilometers (km)</option>
                      <option value="mi">Miles (mi)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Country</label>
                    <input
                      type="text"
                      value={form.country}
                      onChange={(e) => setForm((p) => ({ ...p, country: e.target.value }))}
                      className="w-full h-10 rounded-xl border border-slate-200 px-3.5 py-2 text-xs focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate("/admin/zones")}
              className="px-4 py-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold text-sm transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-sm disabled:opacity-50 transition-colors"
            >
              <IoCheckmarkCircleOutline className="text-lg" />
              {saving
                ? "Saving Zone..."
                : isEditMode
                ? "Update Zone & Polygon"
                : "Save Service Zone"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
