import { Fragment, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { GoogleMap, Polygon, Marker, InfoWindow } from "@react-google-maps/api";
import { useGoogleMaps } from "../../../hooks/useGoogleMaps";
import {
  IoMapOutline,
  IoAddOutline,
  IoTrashOutline,
  IoSearchOutline,
  IoRefreshOutline,
  IoCreateOutline,
  IoShieldCheckmarkOutline,
  IoGlobeOutline,
  IoLocateOutline,
  IoPeopleOutline,
  IoCloseOutline,
  IoLayersOutline,
  IoEyeOutline,
  IoEyeOffOutline,
  IoCalendarOutline,
  IoChevronDownOutline,
  IoChevronForwardOutline,
} from "react-icons/io5";
import {
  adminGetZones,
  adminToggleZoneStatus,
  adminDeleteZone,
  adminSyncVendorsInZone,
  adminGetStates,
  adminGetCities,
  getActiveZones,
  adminUpdateZoneEnforcement,
  detectZone,
} from "../../../services/zoneApi";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import ConfirmModal from "../../shared/components/ConfirmModal";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import CustomDropdown from "../../shared/components/CustomDropdown";

const DEFAULT_MAP_CENTER = { lat: 20.5937, lng: 78.9629 };
const PAGE_SIZE = 20;

function getPolygonCenter(coords) {
  if (!Array.isArray(coords) || coords.length === 0) return DEFAULT_MAP_CENTER;
  const sum = coords.reduce(
    (acc, pt) => ({ lat: acc.lat + Number(pt.lat || 0), lng: acc.lng + Number(pt.lng || 0) }),
    { lat: 0, lng: 0 }
  );
  return { lat: sum.lat / coords.length, lng: sum.lng / coords.length };
}

/** Reusable zone table row — used in both flat and grouped views */
function ZoneRow({ z, isSelected, onLocate, onEdit, onToggle, onSync, onDelete, indent = false }) {
  const showDisplayName = z.displayName && z.displayName !== z.name;
  const showDistrict = z.district && z.district !== z.city;
  const pointCount = z.coordinates?.length || 0;

  return (
    <tr
      className={`border-b border-slate-100 transition-colors ${
        isSelected ? "bg-blue-50/70" : "hover:bg-slate-50/80"
      }`}
    >
      <td className={`py-3 ${indent ? "pl-9 pr-3" : "px-3"}`}>
        <div className="flex items-start gap-2.5">
          <span
            className="w-3 h-3 rounded-full shrink-0 mt-1 ring-2 ring-white shadow-xs"
            style={{ backgroundColor: z.color || "#2563EB" }}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onLocate(z)}
                className="font-semibold text-slate-900 hover:text-blue-600 text-left transition-colors"
                title="Highlight zone on map"
              >
                {z.name}
              </button>
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 text-[10px] font-semibold text-slate-500">
                {pointCount} pts
              </span>
            </div>
            {showDisplayName && (
              <p className="text-xs text-slate-500 mt-0.5 truncate">{z.displayName}</p>
            )}
          </div>
        </div>
      </td>

      {!indent ? (
        <td className="py-3 px-3 text-xs text-slate-600">
          <div className="flex flex-col gap-0.5">
            {z.city && <span className="font-medium text-slate-800">{z.city}</span>}
            {showDistrict && <span className="text-slate-500">{z.district}</span>}
            {z.state && <span className="text-slate-400">{z.state}</span>}
          </div>
        </td>
      ) : (
        <td className="py-3 px-3 text-xs text-slate-600">
          {showDistrict ? (
            <span className="text-slate-700 font-medium">{z.district}</span>
          ) : (
            <span className="text-slate-400">{z.state || "—"}</span>
          )}
        </td>
      )}

      <td className="py-3 px-3">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold tabular-nums ${
            (z.vendorCount || 0) > 0
              ? "bg-blue-50 text-blue-700"
              : "bg-slate-100 text-slate-500"
          }`}
        >
          <IoPeopleOutline className="text-xs" />
          {z.vendorCount ?? 0}
        </span>
      </td>

      <td className="py-3 px-3">
        <span className="text-xs font-semibold text-slate-700 tabular-nums">
          {z.bookingCount ?? 0}
        </span>
      </td>

      <td className="py-3 px-3 whitespace-nowrap">
        <button
          type="button"
          onClick={() => onToggle(z)}
          title={
            !z.isActive
              ? "Zone is Inactive — click to activate"
              : z.pausedReason
              ? `Zone is ON, but paused (${z.pausedReason}) — click to toggle`
              : "Zone is Active — click to deactivate"
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all whitespace-nowrap cursor-pointer ${
            !z.isActive
              ? "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
              : z.pausedReason
              ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
              : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              !z.isActive
                ? "bg-slate-400"
                : z.pausedReason
                ? "bg-amber-500"
                : "bg-emerald-500"
            }`}
          />
          {!z.isActive ? "Inactive" : z.pausedReason ? `Paused (${z.pausedReason})` : "Active"}
        </button>
      </td>

      <td className="py-3 px-3 text-right">
        <div className="inline-flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => onLocate(z)}
            title="Show polygon on map"
            className={`p-1.5 rounded-lg border transition-colors ${
              isSelected
                ? "bg-blue-600 text-white border-blue-600"
                : "border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-blue-600"
            }`}
          >
            <IoLocateOutline className="text-sm" />
          </button>
          <button
            type="button"
            onClick={() => onSync(z)}
            title="Auto-assign unzoned experts inside this polygon"
            className="p-1.5 rounded-lg border border-slate-200 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-200 transition-colors"
          >
            <IoPeopleOutline className="text-sm" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(z)}
            title="Edit zone & polygon boundary"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold transition-colors"
          >
            <IoCreateOutline className="text-sm" />
            Edit
          </button>
          <button
            type="button"
            onClick={() => onDelete(z)}
            title="Delete zone"
            className="p-1.5 rounded-lg border border-transparent text-rose-500 hover:bg-rose-50 hover:border-rose-200 transition-colors"
          >
            <IoTrashOutline className="text-sm" />
          </button>
        </div>
      </td>
    </tr>
  );
}

export default function AdminZones() {
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isLoaded: mapsLoaded } = useGoogleMaps();
  const mapRef = useRef(null);

  const [zones, setZones] = useState([]);
  const [statesList, setStatesList] = useState([]);
  const [citiesList, setCitiesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState(() => searchParams.get("search") || "");
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get("status") || "");
  const [stateFilter, setStateFilter] = useState(() => searchParams.get("state") || "");
  const [cityFilter, setCityFilter] = useState(() => searchParams.get("city") || "");
  const [groupByCity, setGroupByCity] = useState(true);
  const [showMap, setShowMap] = useState(false);
  const [showTester, setShowTester] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState(null);
  const [selectedCityCluster, setSelectedCityCluster] = useState(null);
  const [expandedCities, setExpandedCities] = useState({});
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [strictEnforcement, setStrictEnforcement] = useState(true);
  const [updatingEnforcement, setUpdatingEnforcement] = useState(false);

  const [testCoords, setTestCoords] = useState({ lat: "", lng: "" });
  const [testResult, setTestResult] = useState(null);
  const [testMarker, setTestMarker] = useState(null);
  const [testingCoord, setTestingCoord] = useState(false);

  // Fetch unfiltered list once/on refresh so State chips & KPIs always reflect full hierarchy,
  // then filter client-side cleanly across search, state, city, and status.
  const loadZones = useCallback(async () => {
    try {
      setRefreshing(true);
      const res = await adminGetZones();
      if (res?.success) {
        setZones(res.data?.zones || []);
      }
    } catch (err) {
      handleApiError(err, "Failed to load service zones");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([adminGetZones(), adminGetStates(), adminGetCities(), getActiveZones().catch(() => null)])
      .then(([zonesRes, statesRes, citiesRes, activeRes]) => {
        if (!active) return;
        if (zonesRes?.success) setZones(zonesRes.data?.zones || []);
        if (statesRes?.success) setStatesList(statesRes.data?.states || []);
        if (citiesRes?.success) setCitiesList(citiesRes.data?.cities || []);
        if (activeRes?.success) setStrictEnforcement(Boolean(activeRes.data?.strictZoneEnforcement));
      })
      .catch((err) => {
        if (active) handleApiError(err, "Failed to load service zones");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleToggleStrictEnforcement = async () => {
    const nextVal = !strictEnforcement;
    try {
      setUpdatingEnforcement(true);
      const res = await adminUpdateZoneEnforcement(nextVal);
      if (res?.success) {
        setStrictEnforcement(nextVal);
        toast.showSuccess(
          nextVal
            ? "Strict Zone Mode enabled: outside areas show Coming Soon & capture Expansion Requests"
            : "Open Mode enabled: bookings allowed outside active zones"
        );
      }
    } catch (err) {
      handleApiError(err, "Failed to update service zone mode");
    } finally {
      setUpdatingEnforcement(false);
    }
  };

  // Keep URL query params synced for shareable/bookmarkable deep links
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (search.trim()) nextParams.set("search", search.trim());
    if (stateFilter) nextParams.set("state", stateFilter);
    if (cityFilter) nextParams.set("city", cityFilter);
    if (statusFilter !== "") nextParams.set("status", statusFilter);
    setSearchParams(nextParams, { replace: true });
  }, [search, stateFilter, cityFilter, statusFilter, setSearchParams]);

  // Build unique state list & zone counts per state
  const stateStats = useMemo(() => {
    const counts = {};
    zones.forEach((z) => {
      const st = z.state?.trim() || "Other";
      counts[st] = (counts[st] || 0) + 1;
    });
    const names = [...new Set([
      ...statesList.map((s) => s.name).filter(Boolean),
      ...zones.map((z) => z.state).filter(Boolean),
    ])].sort();
    return { counts, names };
  }, [zones, statesList]);

  const uniqueCities = useMemo(() => {
    return [...new Set([
      ...citiesList
        .filter((c) => !stateFilter || c.stateName?.toLowerCase() === stateFilter.toLowerCase())
        .map((c) => c.name)
        .filter(Boolean),
      ...zones
        .filter((z) => !stateFilter || z.state?.toLowerCase() === stateFilter.toLowerCase())
        .map((z) => z.city)
        .filter(Boolean),
    ])].sort();
  }, [citiesList, zones, stateFilter]);

  const filteredZones = useMemo(() => {
    const q = search.trim().toLowerCase();
    return zones.filter((z) => {
      if (stateFilter && z.state?.toLowerCase() !== stateFilter.toLowerCase()) return false;
      if (cityFilter && z.city?.toLowerCase() !== cityFilter.toLowerCase()) return false;
      if (statusFilter === "true" && !z.isActive) return false;
      if (statusFilter === "false" && z.isActive) return false;
      if (q) {
        const hay = [z.name, z.displayName, z.city, z.district, z.state]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [zones, stateFilter, cityFilter, statusFilter, search]);

  // Keep page within valid range cleanly when filters narrow filteredZones
  const totalPages = Math.max(1, Math.ceil(filteredZones.length / PAGE_SIZE));

  // Group as State -> City -> Zones
  const stateCityTree = useMemo(() => {
    const byState = {};
    filteredZones.forEach((z) => {
      const stKey = z.state?.trim() || "— Unassigned State —";
      const cityKey = z.city?.trim() || "— No City —";
      const compositeCityKey = `${stKey}::${cityKey}`;
      if (!byState[stKey]) {
        byState[stKey] = { stateName: stKey, cities: {}, zoneCount: 0 };
      }
      if (!byState[stKey].cities[compositeCityKey]) {
        byState[stKey].cities[compositeCityKey] = {
          compositeKey: compositeCityKey,
          cityName: cityKey,
          stateName: z.state || "",
          country: z.country || "India",
          cityId: z.cityId?._id || z.cityId || "",
          zones: [],
          activeCount: 0,
          vendorCount: 0,
          bookingCount: 0,
        };
      }
      const bucket = byState[stKey].cities[compositeCityKey];
      bucket.zones.push(z);
      if (z.isActive && z.effectiveActive !== false) bucket.activeCount += 1;
      bucket.vendorCount += z.vendorCount || 0;
      bucket.bookingCount += z.bookingCount || 0;
      byState[stKey].zoneCount += 1;
    });

    const sortedStates = Object.values(byState).sort((a, b) => {
      if (a.stateName === "— Unassigned State —") return 1;
      if (b.stateName === "— Unassigned State —") return -1;
      return a.stateName.localeCompare(b.stateName);
    });

    return sortedStates.map((stGroup) => {
      const sortedCities = Object.values(stGroup.cities).sort((a, b) => {
        if (a.cityName === "— No City —") return 1;
        if (b.cityName === "— No City —") return -1;
        return a.cityName.localeCompare(b.cityName);
      });
      return { ...stGroup, sortedCities };
    });
  }, [filteredZones]);

  const allCityGroups = useMemo(
    () => stateCityTree.flatMap((s) => s.sortedCities),
    [stateCityTree]
  );

  // Auto-expand cities when list is small or user searched/filtered a city;
  // auto-collapse once there are many cities (> 3 cities or > 12 zones) so scale stays manageable.
  const defaultExpandCities =
    Boolean(search.trim() || cityFilter) ||
    (filteredZones.length <= 12 && allCityGroups.length <= 3);

  const isCityExpanded = useCallback(
    (compositeKey) => {
      if (expandedCities[compositeKey] !== undefined) return expandedCities[compositeKey];
      return defaultExpandCities;
    },
    [expandedCities, defaultExpandCities]
  );

  const toggleCityAccordion = (compositeKey) => {
    setExpandedCities((prev) => ({
      ...prev,
      [compositeKey]: !isCityExpanded(compositeKey),
    }));
  };

  const setAllCitiesExpanded = (expand) => {
    const next = {};
    allCityGroups.forEach((c) => {
      next[c.compositeKey] = expand;
    });
    setExpandedCities(next);
  };

  const anyCityExpanded = allCityGroups.some((c) => isCityExpanded(c.compositeKey));

  // Switch map to city summary clusters when viewing many zones across multiple states
  const useClusterPinsOnMap =
    !stateFilter &&
    !cityFilter &&
    !selectedZoneId &&
    filteredZones.length > 15 &&
    allCityGroups.length > 3;

  const fitBoundsForZones = useCallback((zonesToFit) => {
    if (!mapRef.current || !window.google?.maps) return;
    const coordsList = zonesToFit.flatMap((z) =>
      Array.isArray(z.coordinates) ? z.coordinates : []
    );
    if (coordsList.length === 0) return;
    const bounds = new window.google.maps.LatLngBounds();
    coordsList.forEach((pt) => {
      if (pt?.lat != null && pt?.lng != null) {
        bounds.extend({ lat: Number(pt.lat), lng: Number(pt.lng) });
      }
    });
    if (!bounds.isEmpty()) {
      mapRef.current.fitBounds(bounds, 48);
    }
  }, []);

  useEffect(() => {
    if (!showMap || !mapsLoaded || selectedZoneId) return;
    fitBoundsForZones(filteredZones);
  }, [filteredZones, showMap, mapsLoaded, selectedZoneId, fitBoundsForZones]);

  const handleLocateZone = useCallback(
    (zone) => {
      setShowMap(true);
      setSelectedCityCluster(null);
      setSelectedZoneId(zone._id);
      if (zone.state || zone.city) {
        const key = `${zone.state?.trim() || "— Unassigned State —"}::${zone.city?.trim() || "— No City —"}`;
        setExpandedCities((prev) => ({ ...prev, [key]: true }));
      }
      if (mapRef.current && Array.isArray(zone.coordinates) && zone.coordinates.length > 0) {
        fitBoundsForZones([zone]);
      }
    },
    [fitBoundsForZones]
  );

  const handleLocateCityGroup = useCallback(
    (cityGroup) => {
      setShowMap(true);
      setSelectedZoneId(null);
      setSelectedCityCluster(null);
      setExpandedCities((prev) => ({ ...prev, [cityGroup.compositeKey]: true }));
      fitBoundsForZones(cityGroup.zones);
    },
    [fitBoundsForZones]
  );

  const handleToggleStatus = async (zone) => {
    try {
      const res = await adminToggleZoneStatus(zone._id, !zone.isActive);
      if (res.success) {
        toast.showSuccess(`Zone "${zone.name}" ${!zone.isActive ? "activated" : "deactivated"}`);
        await loadZones();
      }
    } catch (err) {
      handleApiError(err, "Failed to update zone status");
    }
  };

  const handleSyncVendors = async (zone) => {
    const loadingToast = toast.showLoading(`Syncing experts inside ${zone.name}...`);
    try {
      const res = await adminSyncVendorsInZone(zone._id);
      toast.dismissToast(loadingToast);
      if (res.success) {
        toast.showSuccess(res.message || "Experts synced");
        await loadZones();
      }
    } catch (err) {
      toast.dismissToast(loadingToast);
      handleApiError(err, "Failed to sync experts");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    try {
      setDeleting(true);
      const res = await adminDeleteZone(target._id, false);
      if (res.success) {
        setZones((prev) => prev.filter((z) => z._id !== target._id));
        if (selectedZoneId === target._id) setSelectedZoneId(null);
        setDeleteTarget(null);
        toast.showSuccess("Zone deleted");
        loadZones();
      }
    } catch (err) {
      handleApiError(err, "Failed to delete zone");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleLatPasteOrChange = (val) => {
    const pairMatch = String(val).trim().match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
    if (pairMatch) {
      setTestCoords({ lat: pairMatch[1], lng: pairMatch[2] });
      return;
    }
    setTestCoords((p) => ({ ...p, lat: val }));
  };

  const handleTestDetection = async () => {
    const lat = parseFloat(testCoords.lat);
    const lng = parseFloat(testCoords.lng);
    if (isNaN(lat) || isNaN(lng)) {
      toast.showError("Enter valid latitude and longitude (or paste 'lat, lng')");
      return;
    }
    try {
      setTestingCoord(true);
      const res = await detectZone(lat, lng);
      if (res.success) {
        setTestResult(res.data);
        setTestMarker({ lat, lng });
        setShowMap(true);
        setSelectedZoneId(res.data?.zone?._id || null);
        if (mapRef.current) {
          mapRef.current.panTo({ lat, lng });
          mapRef.current.setZoom(11);
        }
      }
    } catch (err) {
      handleApiError(err, "Detection check failed");
    } finally {
      setTestingCoord(false);
    }
  };

  const clearAllFilters = () => {
    setSearch("");
    setStateFilter("");
    setCityFilter("");
    setStatusFilter("");
    setSelectedZoneId(null);
    setSelectedCityCluster(null);
  };

  const hasActiveFilters = Boolean(search.trim() || stateFilter || cityFilter || statusFilter !== "");
  const activeCount = zones.filter((z) => z.isActive && z.effectiveActive !== false).length;
  const pausedOrInactiveCount = zones.length - activeCount;
  const totalVendors = zones.reduce((s, z) => s + (z.vendorCount || 0), 0);
  const totalBookings = zones.reduce((s, z) => s + (z.bookingCount || 0), 0);
  const totalCitiesCount = useMemo(
    () => new Set(zones.map((z) => `${z.state || ""}::${z.city || ""}`).filter((k) => !k.endsWith("::"))).size,
    [zones]
  );
  const selectedZone = filteredZones.find((z) => z._id === selectedZoneId) || null;

  // Pagination for Flat view
  const safePage = Math.min(page, totalPages);
  const paginatedFlatZones = filteredZones.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Quick State Bar chips (states that have zones first, up to 7 pills)
  const statesWithZones = stateStats.names.filter((s) => (stateStats.counts[s] || 0) > 0);
  const chipStates = statesWithZones.slice(0, 7);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-blue-50 text-blue-600 shrink-0">
              <IoMapOutline className="text-xl" />
            </span>
            Service Zones Directory
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage city polygon boundaries across states controlling customer availability, expert matching, and bookings.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleStrictEnforcement}
            disabled={updatingEnforcement}
            title="Toggle whether customer bookings are restricted strictly to active zones or allowed nationwide"
            className={`inline-flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
              strictEnforcement
                ? "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                : "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${strictEnforcement ? "bg-emerald-500" : "bg-amber-500"}`} />
            {strictEnforcement ? "Strict: Active Zones Only" : "Open: All-India Bookings"}
          </button>
          <button
            type="button"
            onClick={loadZones}
            disabled={refreshing}
            className="inline-flex items-center justify-center p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors disabled:opacity-50"
            title="Refresh zones"
          >
            <IoRefreshOutline className={`text-lg ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <Link
            to="/admin/locations"
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50/80 hover:bg-indigo-100 text-indigo-700 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <IoGlobeOutline className="text-base" />
            States &amp; Cities
          </Link>
          <button
            type="button"
            onClick={() => navigate("/admin/zones/new")}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-colors whitespace-nowrap"
          >
            <IoAddOutline className="text-lg" />
            Add Zone
          </button>
        </div>
      </div>

      {/* Interactive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setStatusFilter("")}
          className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-all ${
            statusFilter === ""
              ? "border-slate-300 ring-1 ring-slate-200"
              : "border-slate-200/80 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Zones</p>
            <IoLayersOutline className="text-slate-400 text-base" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{zones.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {totalCitiesCount} {totalCitiesCount === 1 ? "city" : "cities"} · {statesWithZones.length}{" "}
            {statesWithZones.length === 1 ? "state" : "states"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === "true" ? "" : "true"))}
          className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-all ${
            statusFilter === "true"
              ? "border-emerald-400 ring-2 ring-emerald-100"
              : "border-slate-200/80 hover:border-emerald-200"
          }`}
          title="Click to filter Active Zones"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Active Zones</p>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          </div>
          <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{activeCount}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {pausedOrInactiveCount > 0
              ? `${pausedOrInactiveCount} inactive/paused`
              : "All zones live"}
          </p>
        </button>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Assigned Experts</p>
            <IoPeopleOutline className="text-blue-500 text-base" />
          </div>
          <p className="text-2xl font-bold text-blue-600 mt-1 tabular-nums">{totalVendors}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Primary or city coverage</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Zone Bookings</p>
            <IoCalendarOutline className="text-indigo-500 text-base" />
          </div>
          <p className="text-2xl font-bold text-indigo-600 mt-1 tabular-nums">{totalBookings}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Total matched orders</p>
        </div>
      </div>

      {/* Zones Directory & Coverage Map */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-4">
        {/* Toolbar Row 1: Title + View Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Configured Zones</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold tabular-nums">
              {filteredZones.length}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold transition-colors"
              >
                <IoCloseOutline className="text-sm" />
                Clear filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTester((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                showTester
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
              title="Test whether any GPS coordinate falls inside an active zone"
            >
              <IoShieldCheckmarkOutline className="text-sm" />
              Test Pin
            </button>

            <button
              type="button"
              onClick={() => {
                setShowMap((v) => !v);
                if (showMap) {
                  setSelectedZoneId(null);
                  setSelectedCityCluster(null);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                showMap
                  ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {showMap ? <IoEyeOffOutline className="text-sm" /> : <IoEyeOutline className="text-sm" />}
              {showMap ? "Hide Map" : "Show Map"}
            </button>

            {groupByCity && allCityGroups.length > 1 && (
              <button
                type="button"
                onClick={() => setAllCitiesExpanded(!anyCityExpanded)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {anyCityExpanded ? "Collapse Cities" : "Expand Cities"}
              </button>
            )}

            <button
              type="button"
              onClick={() => setGroupByCity((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                groupByCity
                  ? "bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
              title="Toggle State/City grouped accordion vs flat paginated table"
            >
              <IoLayersOutline className="text-sm" />
              {groupByCity ? "Grouped" : "Flat List"}
            </button>
          </div>
        </div>

        {/* Quick State Filter Chips (shows immediately when 2+ states have zones) */}
        {statesWithZones.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setStateFilter("");
                setCityFilter("");
                setSelectedZoneId(null);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                !stateFilter
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
              }`}
            >
              All States ({zones.length})
            </button>
            {chipStates.map((st) => {
              const active = stateFilter.toLowerCase() === st.toLowerCase();
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStateFilter(active ? "" : st);
                    setCityFilter("");
                    setSelectedZoneId(null);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                    active
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {st} ({stateStats.counts[st] || 0})
                </button>
              );
            })}
            {statesWithZones.length > chipStates.length && (
              <span className="text-[11px] text-slate-400 px-2 whitespace-nowrap">
                +{statesWithZones.length - chipStates.length} more in State filter ▾
              </span>
            )}
          </div>
        )}

        {/* Collapsible Coordinate Serviceability Tester */}
        {showTester && (
          <div className="bg-slate-50 rounded-xl border border-slate-200/90 px-4 py-3 flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <IoLocateOutline className="text-blue-600 text-base" />
              Check Coordinate:
            </span>
            <input
              type="text"
              placeholder="Lat or 'lat, lng' (e.g. 17.385, 78.486)"
              value={testCoords.lat}
              onChange={(e) => handleLatPasteOrChange(e.target.value)}
              className="w-56 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-blue-500 outline-none"
            />
            <input
              type="number"
              step="any"
              placeholder="Lng (e.g. 78.486)"
              value={testCoords.lng}
              onChange={(e) => setTestCoords((p) => ({ ...p, lng: e.target.value }))}
              className="w-36 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-blue-500 outline-none"
            />
            <button
              type="button"
              onClick={handleTestDetection}
              disabled={testingCoord}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              {testingCoord ? "Checking..." : "Check Zone"}
            </button>
            {testResult && (
              <span
                className={`text-xs font-bold px-3 py-1 rounded-full ${
                  testResult.status === "IN_SERVICE"
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                {testResult.status}
                {testResult.zone ? ` — ${testResult.zone.displayName || testResult.zone.name}` : ""}
              </span>
            )}
            {testMarker && (
              <button
                type="button"
                onClick={() => {
                  setTestMarker(null);
                  setTestResult(null);
                  setTestCoords({ lat: "", lng: "" });
                }}
                className="ml-auto text-xs text-slate-500 hover:text-slate-700 font-medium"
              >
                Clear Pin
              </button>
            )}
          </div>
        )}

        {/* Toolbar Row 2: Dedicated Filter & Search Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <IoSearchOutline className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-base" />
            <input
              type="text"
              placeholder="Search by zone name, city, district, or state..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-8 py-2 rounded-xl border border-slate-200 text-sm focus:border-blue-500 outline-none bg-slate-50/40 focus:bg-white transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                title="Clear search"
              >
                <IoCloseOutline className="text-base" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <CustomDropdown
                size="sm"
                searchable
                searchPlaceholder="Filter state..."
                placeholder="All States"
                value={stateFilter}
                onChange={(val) => {
                  setStateFilter(val);
                  setCityFilter("");
                  setSelectedZoneId(null);
                  setSelectedCityCluster(null);
                }}
                options={[
                  { value: "", label: "All States" },
                  ...stateStats.names.map((s) => ({
                    value: s,
                    label: `${s} (${stateStats.counts[s] || 0})`,
                  })),
                ]}
              />
            </div>

            <div className="w-44">
              <CustomDropdown
                size="sm"
                searchable
                searchPlaceholder="Filter city..."
                placeholder="All Cities"
                value={cityFilter}
                onChange={(val) => {
                  setCityFilter(val);
                  setSelectedZoneId(null);
                  setSelectedCityCluster(null);
                }}
                options={[
                  { value: "", label: "All Cities" },
                  ...uniqueCities.map((c) => ({ value: c, label: c })),
                ]}
              />
            </div>

            <div className="w-36">
              <CustomDropdown
                size="sm"
                placeholder="All Statuses"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val)}
                options={[
                  { value: "", label: "All Statuses" },
                  { value: "true", label: "Active Only" },
                  { value: "false", label: "Inactive Only" },
                ]}
              />
            </div>
          </div>
        </div>

        {/* Interactive Live Coverage Map */}
        {showMap && filteredZones.length > 0 && mapsLoaded && (
          <div className="rounded-xl overflow-hidden border border-slate-200 relative">
            <div className="h-[260px] w-full">
              <GoogleMap
                mapContainerStyle={{ width: "100%", height: "100%" }}
                defaultCenter={DEFAULT_MAP_CENTER}
                defaultZoom={5}
                onLoad={(map) => {
                  mapRef.current = map;
                  fitBoundsForZones(filteredZones);
                }}
                options={{
                  mapTypeControl: false,
                  streetViewControl: false,
                  fullscreenControl: true,
                }}
              >
                {useClusterPinsOnMap
                  ? allCityGroups.map((cg) => {
                      const firstWithCoords = cg.zones.find(
                        (z) => Array.isArray(z.coordinates) && z.coordinates.length > 0
                      );
                      if (!firstWithCoords) return null;
                      const pos = getPolygonCenter(firstWithCoords.coordinates);
                      return (
                        <Marker
                          key={cg.compositeKey}
                          position={pos}
                          label={{
                            text: String(cg.zones.length),
                            color: "#ffffff",
                            fontWeight: "bold",
                            fontSize: "11px",
                          }}
                          onClick={() => setSelectedCityCluster(cg)}
                        />
                      );
                    })
                  : filteredZones.map((z) => {
                      if (!Array.isArray(z.coordinates) || z.coordinates.length < 3) return null;
                      const isSelected = z._id === selectedZoneId;
                      const strokeColor = z.isActive ? (z.color || "#2563EB") : "#64748B";
                      return (
                        <Polygon
                          key={z._id}
                          paths={z.coordinates}
                          onClick={() => handleLocateZone(z)}
                          options={{
                            fillColor: strokeColor,
                            fillOpacity: isSelected ? 0.35 : 0.16,
                            strokeColor,
                            strokeOpacity: z.isActive ? 0.95 : 0.55,
                            strokeWeight: isSelected ? 3 : 1.75,
                            clickable: true,
                          }}
                        />
                      );
                    })}

                {testMarker && <Marker position={testMarker} />}

                {selectedCityCluster && useClusterPinsOnMap && (
                  <InfoWindow
                    position={getPolygonCenter(
                      selectedCityCluster.zones.find((z) => z.coordinates?.length)?.coordinates
                    )}
                    onCloseClick={() => setSelectedCityCluster(null)}
                  >
                    <div className="p-1 min-w-[170px] space-y-1.5">
                      <p className="text-xs font-bold text-slate-900">{selectedCityCluster.cityName}</p>
                      <p className="text-[11px] text-slate-500">
                        {selectedCityCluster.stateName} · {selectedCityCluster.zones.length} zones ({selectedCityCluster.activeCount} active)
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedCityCluster.stateName) setStateFilter(selectedCityCluster.stateName);
                          if (selectedCityCluster.cityName !== "— No City —") {
                            setCityFilter(selectedCityCluster.cityName);
                          }
                          setSelectedCityCluster(null);
                        }}
                        className="w-full mt-1 px-2.5 py-1 rounded-md bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
                      >
                        Inspect City Polygons
                      </button>
                    </div>
                  </InfoWindow>
                )}

                {selectedZone && Array.isArray(selectedZone.coordinates) && selectedZone.coordinates.length > 0 && (
                  <InfoWindow
                    position={getPolygonCenter(selectedZone.coordinates)}
                    onCloseClick={() => {
                      setSelectedZoneId(null);
                      fitBoundsForZones(filteredZones);
                    }}
                  >
                    <div className="p-1 min-w-[170px] space-y-1.5">
                      <p className="text-xs font-bold text-slate-900">{selectedZone.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {[selectedZone.city, selectedZone.state].filter(Boolean).join(", ")}
                      </p>
                      <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-700">
                        <span>{selectedZone.vendorCount ?? 0} experts</span>
                        <span>{selectedZone.bookingCount ?? 0} bookings</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(`/admin/zones/${selectedZone._id}/edit`)}
                        className="w-full mt-1 px-2.5 py-1 rounded-md bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
                      >
                        Edit Polygon
                      </button>
                    </div>
                  </InfoWindow>
                )}
              </GoogleMap>
            </div>

            {useClusterPinsOnMap && (
              <div className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded-lg bg-white/95 shadow border border-slate-200 text-xs font-semibold text-slate-700">
                City Overview ({allCityGroups.length} cities) — click a pin or filter a State to inspect polygons
              </div>
            )}

            {selectedZoneId && (
              <button
                type="button"
                onClick={() => {
                  setSelectedZoneId(null);
                  fitBoundsForZones(filteredZones);
                }}
                className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded-lg bg-white/95 shadow border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-white"
              >
                Reset Map Zoom (Show All)
              </button>
            )}
          </div>
        )}

        {/* Table Content */}
        {loading ? (
          <div className="py-12 flex justify-center">
            <LoadingSpinner />
          </div>
        ) : filteredZones.length === 0 ? (
          <div className="py-12 text-center space-y-3 border border-dashed border-slate-200 rounded-xl bg-slate-50/40">
            <p className="text-slate-600 text-sm font-medium">
              {zones.length === 0
                ? "No service zones configured yet. Add a City (with auto-zone) or draw a polygon boundary."
                : "No zones match your current search or filters."}
            </p>
            <div className="flex items-center justify-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Clear Filters
                </button>
              )}
              {zones.length === 0 && (
                <button
                  type="button"
                  onClick={() => navigate("/admin/zones/new")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <IoAddOutline className="text-base" />
                  Add First Zone
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-3">Zone</th>
                    <th className="py-3 px-3">{groupByCity ? "Sub-area / State" : "City / State"}</th>
                    <th className="py-3 px-3">Experts</th>
                    <th className="py-3 px-3">Bookings</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="text-sm bg-white">
                  {groupByCity ? (
                    stateCityTree.map((stGroup) => {
                      const showStateBanner = stateCityTree.length > 1;
                      return (
                        <Fragment key={stGroup.stateName}>
                          {showStateBanner && (
                            <tr className="bg-slate-100/90 border-y border-slate-200">
                              <td colSpan={6} className="py-2 px-3">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <IoGlobeOutline className="text-indigo-600 text-sm" />
                                    <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                                      {stGroup.stateName}
                                    </span>
                                    <span className="text-xs text-slate-500">
                                      {stGroup.sortedCities.length} {stGroup.sortedCities.length === 1 ? "city" : "cities"} · {stGroup.zoneCount} {stGroup.zoneCount === 1 ? "zone" : "zones"}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStateFilter(stGroup.stateName);
                                      setCityFilter("");
                                    }}
                                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                                  >
                                    Focus State
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}

                          {stGroup.sortedCities.map((cg) => {
                            const expanded = isCityExpanded(cg.compositeKey);
                            return (
                              <Fragment key={cg.compositeKey}>
                                <tr
                                  onClick={() => toggleCityAccordion(cg.compositeKey)}
                                  className="bg-slate-50/75 hover:bg-slate-100/70 border-y border-slate-200/80 cursor-pointer transition-colors"
                                >
                                  <td colSpan={6} className="py-2.5 px-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        {expanded ? (
                                          <IoChevronDownOutline className="text-slate-500 text-sm shrink-0" />
                                        ) : (
                                          <IoChevronForwardOutline className="text-slate-500 text-sm shrink-0" />
                                        )}
                                        <IoMapOutline className="text-blue-600 shrink-0" />
                                        <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                                          {cg.cityName}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-slate-600">
                                          {cg.zones.length} {cg.zones.length === 1 ? "zone" : "zones"}
                                        </span>
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                            cg.activeCount > 0
                                              ? "bg-emerald-50 text-emerald-700"
                                              : "bg-slate-200/70 text-slate-600"
                                          }`}
                                        >
                                          {cg.activeCount} active
                                        </span>
                                        {cg.stateName && cg.cityName !== "— No City —" && !showStateBanner && (
                                          <span className="text-xs text-slate-400">
                                            · {cg.stateName}, {cg.country}
                                          </span>
                                        )}
                                        {!expanded && (
                                          <span className="text-[11px] text-slate-500 ml-1">
                                            · {cg.vendorCount} experts · {cg.bookingCount} bookings
                                          </span>
                                        )}
                                      </div>

                                      <div
                                        className="flex items-center gap-3"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => handleLocateCityGroup(cg)}
                                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-blue-600"
                                          title={`Focus ${cg.cityName} on map`}
                                        >
                                          <IoLocateOutline className="text-sm" />
                                          Locate
                                        </button>
                                        {cg.cityId && (
                                          <Link
                                            to={`/admin/zones/new?cityId=${cg.cityId}`}
                                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                                          >
                                            <IoAddOutline className="text-sm" />
                                            Add zone
                                          </Link>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                </tr>

                                {expanded &&
                                  cg.zones.map((z) => (
                                    <ZoneRow
                                      key={z._id}
                                      z={z}
                                      isSelected={selectedZoneId === z._id}
                                      onLocate={handleLocateZone}
                                      onEdit={(zone) => navigate(`/admin/zones/${zone._id}/edit`)}
                                      onToggle={handleToggleStatus}
                                      onSync={handleSyncVendors}
                                      onDelete={setDeleteTarget}
                                      indent
                                    />
                                  ))}
                              </Fragment>
                            );
                          })}
                        </Fragment>
                      );
                    })
                  ) : (
                    paginatedFlatZones.map((z) => (
                      <ZoneRow
                        key={z._id}
                        z={z}
                        isSelected={selectedZoneId === z._id}
                        onLocate={handleLocateZone}
                        onEdit={(zone) => navigate(`/admin/zones/${zone._id}/edit`)}
                        onToggle={handleToggleStatus}
                        onSync={handleSyncVendors}
                        onDelete={setDeleteTarget}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {!groupByCity && totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                <span>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredZones.length)} of{" "}
                  {filteredZones.length} zones
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold"
                  >
                    Previous
                  </button>
                  <span className="font-semibold">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Service Zone"
        message={`Delete "${deleteTarget?.name}"? Zones still linked to experts or bookings cannot be deleted unless deactivated instead.`}
        confirmText="Delete Zone"
        confirmColor="danger"
        isLoading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
}
