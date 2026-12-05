import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  IoGlobeOutline,
  IoBusinessOutline,
  IoMapOutline,
  IoAddOutline,
  IoCreateOutline,
  IoTrashOutline,
  IoCheckmarkCircleOutline,
  IoCloseCircleOutline,
  IoSearchOutline,
  IoRefreshOutline,
  IoArrowForwardOutline,
} from "react-icons/io5";
import {
  adminGetStates,
  adminCreateState,
  adminUpdateState,
  adminToggleStateStatus,
  adminDeleteState,
  adminGetCities,
  adminCreateCity,
  adminUpdateCity,
  adminToggleCityStatus,
  adminDeleteCity,
} from "../../../services/zoneApi";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import ConfirmModal from "../../shared/components/ConfirmModal";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import CustomDropdown from "../../shared/components/CustomDropdown";
import PlaceAutocompleteInput from "../../../components/PlaceAutocompleteInput";
import { extractAddressComponents } from "../../../utils/geoZoneUtils";
import { getStatesList, getStateCode } from "../../../utils/indianStatesDistricts";
import { getCitiesForState } from "../../../utils/indiaCitiesByState";
import { CITY_ZONE_MATCHING_ENABLED } from "../../../utils/featureFlags";

const EMPTY_STATE_FORM = { name: "", code: "", country: "India", isActive: true, unavailableMessage: "" };
const EMPTY_CITY_FORM = { name: "", stateId: "", isActive: true, autoCreateZone: true, unavailableMessage: "" };

export default function AdminLocations() {
  const toast = useToast();
  const navigate = useNavigate();

  const [states, setStates] = useState([]);
  const [cities, setCities] = useState([]);
  const [loading, setLoading] = useState(true);

  // Selected state filter for cities panel
  const [selectedStateFilter, setSelectedStateFilter] = useState("");
  const [citySearch, setCitySearch] = useState("");

  // State form
  const [editingStateId, setEditingStateId] = useState(null);
  const [stateForm, setStateForm] = useState(EMPTY_STATE_FORM);
  const [customStateMode, setCustomStateMode] = useState(false);
  const [savingState, setSavingState] = useState(false);

  // City form
  const [editingCityId, setEditingCityId] = useState(null);
  const [cityForm, setCityForm] = useState(EMPTY_CITY_FORM);
  const [cityInputMode, setCityInputMode] = useState("list"); // "list" | "google" | "custom"
  const [savingCity, setSavingCity] = useState(false);

  // Confirm delete target: { type: 'state' | 'city', item }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchLocations = useCallback(async () => {
    const [statesRes, citiesRes] = await Promise.all([
      adminGetStates(),
      adminGetCities(),
    ]);
    return {
      states: statesRes?.success ? statesRes.data?.states || [] : [],
      cities: citiesRes?.success ? citiesRes.data?.cities || [] : [],
    };
  }, []);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const { states: loadedStates, cities: loadedCities } = await fetchLocations();
      setStates(loadedStates);
      setCities(loadedCities);
      setCityForm((prev) => {
        if (prev.stateId) return prev;
        const firstActive = loadedStates.find((s) => s.isActive);
        return firstActive ? { ...prev, stateId: firstActive._id } : prev;
      });
    } catch (err) {
      handleApiError(err, "Failed to load states & cities");
    } finally {
      setLoading(false);
    }
  }, [fetchLocations]);

  useEffect(() => {
    let active = true;
    fetchLocations()
      .then(({ states: loadedStates, cities: loadedCities }) => {
        if (!active) return;
        setStates(loadedStates);
        setCities(loadedCities);
        setCityForm((prev) => {
          if (prev.stateId) return prev;
          const firstActive = loadedStates.find((s) => s.isActive);
          return firstActive ? { ...prev, stateId: firstActive._id } : prev;
        });
      })
      .catch((err) => {
        if (active) handleApiError(err, "Failed to load states & cities");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchLocations]);

  // ── State CRUD handlers ────────────────────────────────────────────────────

  const handleSaveState = async (e) => {
    e.preventDefault();
    if (!stateForm.name.trim()) {
      toast.showError("State name is required");
      return;
    }
    try {
      setSavingState(true);
      if (editingStateId) {
        const res = await adminUpdateState(editingStateId, stateForm);
        if (res.success) {
          toast.showSuccess("State updated");
          setEditingStateId(null);
          setCustomStateMode(false);
          setStateForm(EMPTY_STATE_FORM);
          await loadAll();
        }
      } else {
        const res = await adminCreateState(stateForm);
        if (res.success) {
          toast.showSuccess("State created");
          setCustomStateMode(false);
          setStateForm(EMPTY_STATE_FORM);
          await loadAll();
        }
      }
    } catch (err) {
      handleApiError(err, "Failed to save state");
    } finally {
      setSavingState(false);
    }
  };

  const handleToggleState = async (st) => {
    try {
      const res = await adminToggleStateStatus(st._id, !st.isActive);
      if (res.success) {
        toast.showSuccess(res.message || `State ${!st.isActive ? "activated" : "paused"}`);
        await loadAll();
      }
    } catch (err) {
      handleApiError(err, "Failed to update state status");
    }
  };

  // ── City CRUD handlers ─────────────────────────────────────────────────────

  const handleSaveCity = async (e) => {
    e.preventDefault();
    if (!cityForm.stateId) {
      toast.showError("Please select a state first");
      return;
    }
    if (!cityForm.name.trim()) {
      toast.showError("City name is required");
      return;
    }
    try {
      setSavingCity(true);
      if (editingCityId) {
        const res = await adminUpdateCity(editingCityId, cityForm);
        if (res.success) {
          toast.showSuccess("City updated");
          setEditingCityId(null);
          setCityInputMode("list");
          setCityForm((prev) => ({ ...EMPTY_CITY_FORM, stateId: prev.stateId }));
          await loadAll();
        }
      } else {
        const res = await adminCreateCity(cityForm);
        if (res.success) {
          if (res.data?.autoCreatedZone) {
            toast.showSuccess(`City & default zone "${res.data.autoCreatedZone.name}" created`);
          } else if (res.data?.autoZoneSkippedReason && cityForm.autoCreateZone) {
            toast.showSuccess("City created");
            toast.showWarning(res.data.autoZoneSkippedReason);
          } else {
            toast.showSuccess("City created");
          }
          setCityInputMode("list");
          setCityForm((prev) => ({ ...EMPTY_CITY_FORM, stateId: prev.stateId }));
          await loadAll();
        }
      }
    } catch (err) {
      handleApiError(err, "Failed to save city");
    } finally {
      setSavingCity(false);
    }
  };

  const handleToggleCity = async (city) => {
    try {
      const res = await adminToggleCityStatus(city._id, !city.isActive);
      if (res.success) {
        toast.showSuccess(res.message || `City ${!city.isActive ? "activated" : "paused"}`);
        await loadAll();
      }
    } catch (err) {
      handleApiError(err, "Failed to update city status");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    try {
      setDeleting(true);
      if (target.type === "state") {
        const res = await adminDeleteState(target.item._id);
        if (res.success) {
          setStates((prev) => prev.filter((s) => s._id !== target.item._id));
          if (selectedStateFilter === target.item._id) setSelectedStateFilter("");
          setDeleteTarget(null);
          toast.showSuccess("State deleted");
          loadAll();
        }
      } else {
        const res = await adminDeleteCity(target.item._id);
        if (res.success) {
          setCities((prev) => prev.filter((c) => c._id !== target.item._id));
          setDeleteTarget(null);
          toast.showSuccess("City deleted");
          loadAll();
        }
      }
    } catch (err) {
      handleApiError(err, `Failed to delete ${target.type}`);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const filteredCities = cities.filter((c) => {
    const cityStateId = c.stateId?._id || c.stateId || "";
    if (selectedStateFilter && cityStateId !== selectedStateFilter) return false;
    if (citySearch.trim()) {
      const q = citySearch.trim().toLowerCase();
      return (
        c.name?.toLowerCase().includes(q) ||
        c.stateName?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <IoGlobeOutline className="text-blue-600" />
            {CITY_ZONE_MATCHING_ENABLED ? <>States &amp; Cities Management</> : "States"}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {CITY_ZONE_MATCHING_ENABLED
              ? <>Step 1: Add States &rarr; Step 2: Add Cities inside a State &rarr; Step 3: Draw Service Zones inside each City.</>
              : "Customers can book only in the active States listed here. Until you add a State, all of India is open. Experts can live anywhere and are matched by their service radius."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {CITY_ZONE_MATCHING_ENABLED && (
          <button
            type="button"
            onClick={() => navigate("/admin/zones")}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <IoMapOutline className="text-lg" />
            Manage Zone Polygons
          </button>
          )}
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium"
            title="Refresh"
          >
            <IoRefreshOutline />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex justify-center bg-white rounded-2xl border border-slate-200/80">
          <LoadingSpinner />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* ── LEFT: STATES PANEL (4 cols) ───────────────────────────────────── */}
          <div className={`${CITY_ZONE_MATCHING_ENABLED ? "xl:col-span-4" : "xl:col-span-6"} space-y-5`}>
            {/* Add / Edit State Card */}
            <form
              onSubmit={handleSaveState}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <IoGlobeOutline className="text-blue-600 text-base" />
                  {editingStateId ? "Edit State" : "Add State"}
                </h2>
                {editingStateId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingStateId(null);
                      setStateForm(EMPTY_STATE_FORM);
                      setCustomStateMode(false);
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    State / UT <span className="text-rose-500">*</span>
                  </label>
                  {customStateMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomStateMode(false);
                        setStateForm((p) => ({ ...p, name: "", code: "" }));
                      }}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      From list
                    </button>
                  )}
                </div>
                {customStateMode ? (
                  <input
                    type="text"
                    required
                    placeholder="Custom state name"
                    value={stateForm.name}
                    onChange={(e) => setStateForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full h-10 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-blue-500 outline-none"
                  />
                ) : (
                  <CustomDropdown
                    size="sm"
                    searchable
                    searchPlaceholder="Search state or UT..."
                    placeholder="Select State / UT"
                    value={stateForm.name}
                    onChange={(val) => {
                      if (val === "__CUSTOM__") {
                        setCustomStateMode(true);
                        setStateForm((p) => ({ ...p, name: "", code: "" }));
                        return;
                      }
                      setStateForm((p) => ({
                        ...p,
                        name: val,
                        code: getStateCode(val) || p.code,
                      }));
                    }}
                    options={[
                      ...getStatesList().map((stName) => {
                        const alreadyAdded = states.some(
                          (s) => s._id !== editingStateId && s.name?.toLowerCase() === stName.toLowerCase()
                        );
                        return {
                          value: stName,
                          label: stName,
                          badge: alreadyAdded ? "Added" : getStateCode(stName),
                          disabled: alreadyAdded,
                        };
                      }),
                      { value: "__CUSTOM__", label: "+ Enter Custom State Name..." },
                    ]}
                  />
                )}
              </div>

              {/* Listed States fill their code automatically; a custom State needs one typed in */}
              {(customStateMode || CITY_ZONE_MATCHING_ENABLED) && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Code</label>
                  <input
                    type="text"
                    placeholder="TS"
                    maxLength={6}
                    value={stateForm.code}
                    onChange={(e) => setStateForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-24 h-10 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold text-center uppercase focus:border-blue-500 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Disabled / Pause Message (shown to users when Inactive)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="e.g. Services in this state are temporarily paused"
                  value={stateForm.unavailableMessage || ""}
                  onChange={(e) => setStateForm((p) => ({ ...p, unavailableMessage: e.target.value }))}
                  className="w-full h-9 rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={stateForm.isActive}
                    onChange={(e) => setStateForm((p) => ({ ...p, isActive: e.target.checked }))}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Active
                </label>
                <button
                  type="submit"
                  disabled={savingState}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50 whitespace-nowrap"
                >
                  <IoAddOutline className="text-base" />
                  {savingState ? "Saving..." : editingStateId ? "Update State" : "Add State"}
                </button>
              </div>
            </form>

            {/* States List Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  States ({states.length})
                </h3>
                {selectedStateFilter && (
                  <button
                    type="button"
                    onClick={() => setSelectedStateFilter("")}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Show All
                  </button>
                )}
              </div>

              {states.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No states added yet. Select a state above to get started.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-0.5">
                  {states.map((st) => {
                    const isSelected = selectedStateFilter === st._id;
                    return (
                      <div
                        key={st._id}
                        onClick={() => {
                          const next = isSelected ? "" : st._id;
                          setSelectedStateFilter(next);
                          if (next && !editingCityId) {
                            setCityForm((p) => ({ ...p, stateId: next, name: "" }));
                            setCityInputMode("list");
                          }
                        }}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all ${
                          isSelected
                            ? "bg-blue-50/80 border-blue-200 ring-1 ring-blue-100"
                            : "border-transparent hover:bg-slate-50 hover:border-slate-200/70"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-semibold text-sm text-slate-900 truncate">
                              {st.name}
                            </p>
                            {st.code && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                                {st.code}
                              </span>
                            )}
                          </div>
{CITY_ZONE_MATCHING_ENABLED && (
                          <p className="text-xs text-slate-500 mt-0.5">
                            {st.cityCount || 0} {st.cityCount === 1 ? "city" : "cities"} &middot; {st.zoneCount || 0} {st.zoneCount === 1 ? "zone" : "zones"}
                          </p>
                          )}
                          {!st.isActive && st.unavailableMessage && (
                            <p className="text-[11px] text-amber-700 italic mt-0.5 truncate" title={st.unavailableMessage}>
                              Msg: {st.unavailableMessage}
                            </p>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleState(st)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                              st.isActive
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {st.isActive ? <IoCheckmarkCircleOutline /> : <IoCloseCircleOutline />}
                            {st.isActive ? "Active" : "Inactive"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const isListed = getStatesList().includes(st.name);
                              setCustomStateMode(!isListed);
                              setEditingStateId(st._id);
                              setStateForm({
                                name: st.name || "",
                                code: st.code || "",
                                country: st.country || "India",
                                isActive: st.isActive !== false,
                                unavailableMessage: st.unavailableMessage || "",
                              });
                            }}
                            title="Edit state"
                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50"
                          >
                            <IoCreateOutline />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ type: "state", item: st })}
                            title="Delete state"
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          >
                            <IoTrashOutline />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* ── RIGHT: CITIES PANEL (8 cols) ──────────────────────────────────── */}
          {CITY_ZONE_MATCHING_ENABLED && (
          <div className="xl:col-span-8 space-y-5">
            {/* Add / Edit City Card */}
            <form
              onSubmit={handleSaveCity}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <IoBusinessOutline className="text-indigo-600 text-base" />
                  {editingCityId ? "Edit City" : "Add City"}
                </h2>
                {editingCityId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCityId(null);
                      setCityInputMode("list");
                      setCityForm((prev) => ({ ...EMPTY_CITY_FORM, stateId: prev.stateId }));
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select State <span className="text-rose-500">*</span>
                  </label>
                  <CustomDropdown
                    size="sm"
                    searchable
                    searchPlaceholder="Search configured states..."
                    placeholder="-- Choose State --"
                    value={cityForm.stateId}
                    onChange={(val) => {
                      setCityForm((p) => ({ ...p, stateId: val, name: "" }));
                      setCityInputMode("list");
                    }}
                    options={states.map((s) => ({
                      value: s._id,
                      label: s.name,
                      badge: !s.isActive ? "Inactive" : s.code || "",
                    }))}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1 gap-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      City / Town <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex items-center gap-2 text-[11px] font-semibold">
                      {cityInputMode !== "google" && (
                        <button
                          type="button"
                          onClick={() => {
                            setCityInputMode("google");
                            setCityForm((p) => ({ ...p, name: "" }));
                          }}
                          className="text-indigo-600 hover:underline"
                        >
                          Search Google
                        </button>
                      )}
                      {cityInputMode !== "list" && (
                        <button
                          type="button"
                          onClick={() => {
                            setCityInputMode("list");
                            setCityForm((p) => ({ ...p, name: "" }));
                          }}
                          className="text-blue-600 hover:underline"
                        >
                          Choose from list
                        </button>
                      )}
                    </div>
                  </div>
                  {(() => {
                    const selectedSt = states.find((s) => s._id === cityForm.stateId);
                    const stateCities = selectedSt ? getCitiesForState(selectedSt.name) : [];

                    if (cityInputMode === "google") {
                      return (
                        <PlaceAutocompleteInput
                          types={["(cities)"]}
                          placeholder="Search any city or town in India..."
                          value={cityForm.name}
                          onChange={(e) => setCityForm((p) => ({ ...p, name: e.target.value }))}
                          onPlaceSelect={(placeData) => {
                            const comps = extractAddressComponents(placeData.addressComponents);
                            const pickedCity = comps.city || placeData.formattedAddress?.split(",")[0] || "";
                            const matchedSt = comps.state
                              ? states.find((s) => s.name.toLowerCase() === comps.state.toLowerCase())
                              : null;
                            setCityForm((p) => ({
                              ...p,
                              name: pickedCity,
                              stateId: matchedSt ? matchedSt._id : p.stateId,
                            }));
                          }}
                          className="w-full h-10 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-blue-500 outline-none"
                        />
                      );
                    }

                    if (cityInputMode === "custom" || stateCities.length === 0) {
                      return (
                        <input
                          type="text"
                          required
                          placeholder="e.g. Hyderabad"
                          value={cityForm.name}
                          onChange={(e) => setCityForm((p) => ({ ...p, name: e.target.value }))}
                          className="w-full h-10 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-blue-500 outline-none"
                        />
                      );
                    }

                    return (
                      <CustomDropdown
                        size="sm"
                        searchable
                        searchPlaceholder={`Search ${stateCities.length} cities in ${selectedSt.name}...`}
                        placeholder={`-- Select City (${stateCities.length}) --`}
                        value={cityForm.name}
                        onChange={(val) => {
                          if (val === "__CUSTOM__") {
                            setCityInputMode("custom");
                            setCityForm((p) => ({ ...p, name: "" }));
                            return;
                          }
                          setCityForm((p) => ({ ...p, name: val }));
                        }}
                        options={[
                          ...stateCities.map((cityName) => {
                            const alreadyAdded = cities.some(
                              (c) =>
                                c._id !== editingCityId &&
                                (c.stateId?._id || c.stateId) === cityForm.stateId &&
                                c.name?.toLowerCase() === cityName.toLowerCase()
                            );
                            return {
                              value: cityName,
                              label: cityName,
                              badge: alreadyAdded ? "Added" : undefined,
                              disabled: alreadyAdded,
                            };
                          }),
                          { value: "__CUSTOM__", label: "+ Enter Custom City / Town..." },
                        ]}
                      />
                    );
                  })()}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Disabled / Pause Message (optional — shown to users when City is Inactive)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="e.g. Launching in this city next month / Temporarily paused"
                  value={cityForm.unavailableMessage || ""}
                  onChange={(e) => setCityForm((p) => ({ ...p, unavailableMessage: e.target.value }))}
                  className="w-full h-9 rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={cityForm.isActive}
                      onChange={(e) => setCityForm((p) => ({ ...p, isActive: e.target.checked }))}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Active City
                  </label>
                  {!editingCityId && (
                    <label
                      className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-indigo-700"
                      title="Automatically fetch city boundary and create a default active Zone so experts and bookings work immediately"
                    >
                      <input
                        type="checkbox"
                        checked={cityForm.autoCreateZone !== false}
                        onChange={(e) => setCityForm((p) => ({ ...p, autoCreateZone: e.target.checked }))}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      Auto-create default Zone
                    </label>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={savingCity || states.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50"
                >
                  <IoAddOutline className="text-base" />
                  {savingCity ? "Saving..." : editingCityId ? "Update City" : "Add City"}
                </button>
              </div>
            </form>

            {/* Cities Table Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-base font-bold text-slate-900">
                  Cities ({filteredCities.length})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <IoSearchOutline className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search city or state..."
                      value={citySearch}
                      onChange={(e) => setCitySearch(e.target.value)}
                      className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:border-blue-500 outline-none"
                    />
                  </div>
                  <div className="w-48">
                    <CustomDropdown
                      size="sm"
                      searchable
                      searchPlaceholder="Filter state..."
                      placeholder="All States"
                      value={selectedStateFilter}
                      onChange={(val) => setSelectedStateFilter(val)}
                      options={[
                        { value: "", label: "All States" },
                        ...states.map((s) => ({ value: s._id, label: s.name })),
                      ]}
                    />
                  </div>
                </div>
              </div>

              {filteredCities.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  {states.length === 0
                    ? "Add a State on the left first, then add Cities inside it."
                    : "No cities found. Add a city above to start drawing service zones inside it."}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                        <th className="py-3 px-3">City</th>
                        <th className="py-3 px-3">State</th>
                        <th className="py-3 px-3">Zones</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredCities.map((c) => {
                        const stateIdVal = c.stateId?._id || c.stateId || "";
                        return (
                          <tr key={c._id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-3">
                              <p className="font-semibold text-slate-900">{c.name}</p>
                              {!c.isActive && c.unavailableMessage && (
                                <p className="text-[11px] text-amber-700 italic mt-0.5 max-w-[220px] truncate" title={c.unavailableMessage}>
                                  Msg: {c.unavailableMessage}
                                </p>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium whitespace-nowrap">
                                {c.stateName || c.stateId?.name || "—"}
                              </span>
                            </td>
                            <td className="py-3.5 px-3 text-xs font-semibold whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  const st = c.stateName || c.stateId?.name || "";
                                  const params = new URLSearchParams();
                                  if (st) params.set("state", st);
                                  if (c.name) params.set("city", c.name);
                                  navigate(`/admin/zones?${params.toString()}`);
                                }}
                                className="text-slate-700 hover:text-blue-600 hover:underline whitespace-nowrap"
                                title={`View zones in ${c.name}`}
                              >
                                {c.zoneCount || 0} {c.zoneCount === 1 ? "zone" : "zones"}
                              </button>
                            </td>
                            <td className="py-3.5 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleCity(c)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                                    !c.isActive
                                      ? "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                      : c.stateActive === false || c.stateId?.isActive === false
                                      ? "bg-amber-100 text-amber-800 hover:bg-amber-200"
                                      : "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                                  }`}
                                  title={
                                    c.isActive && (c.stateActive === false || c.stateId?.isActive === false)
                                      ? "City is ON, but paused because its parent State is Inactive"
                                      : undefined
                                  }
                                >
                                  {c.isActive ? <IoCheckmarkCircleOutline /> : <IoCloseCircleOutline />}
                                  {!c.isActive
                                    ? "Inactive"
                                    : c.stateActive === false || c.stateId?.isActive === false
                                    ? "Paused (State Off)"
                                    : "Active"}
                                </button>
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate(`/admin/zones/new?cityId=${c._id}&stateId=${stateIdVal}`)
                                  }
                                  title="Add/draw service zone in this city"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold whitespace-nowrap"
                                >
                                  <IoAddOutline className="text-sm" />
                                  Add Zone
                                  <IoArrowForwardOutline className="text-xs" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const stName = c.stateName || c.stateId?.name || "";
                                    const cityList = stName ? getCitiesForState(stName) : [];
                                    setCityInputMode(cityList.length > 0 && !cityList.includes(c.name) ? "custom" : "list");
                                    setEditingCityId(c._id);
                                    setCityForm({
                                      name: c.name || "",
                                      stateId: stateIdVal,
                                      isActive: c.isActive !== false,
                                      unavailableMessage: c.unavailableMessage || "",
                                    });
                                  }}
                                  title="Edit city"
                                  className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50"
                                >
                                  <IoCreateOutline />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget({ type: "city", item: c })}
                                  title="Delete city"
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                                >
                                  <IoTrashOutline />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.type === "state" ? "State" : "City"}`}
        message={`Delete "${deleteTarget?.item?.name}"? ${
          deleteTarget?.type === "state"
            ? "States with linked cities or zones cannot be deleted."
            : "Cities with linked service zones cannot be deleted."
        }`}
        confirmText="Delete"
        confirmColor="danger"
        isLoading={deleting}
        onConfirm={handleConfirmDelete}
        onClose={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
}
