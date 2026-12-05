import AreaRequestForm from "./AreaRequestForm";

/**
 * Shared availability / out-of-service / expansion-request alert card
 * rendered inside customer LocationPicker flows when a pin hits a
 * disabled State/City or lies outside active zones in Strict Mode.
 */
export default function ZoneAvailabilityAlert({ location }) {

  if (!location) return null;

  const isBlocked = Boolean(location.areaDisabled) || (location.serviceStatus === "OUT_OF_SERVICE" && Boolean(location.strictZoneEnforcement));
  if (!location.zoneName && location.serviceStatus !== "OUT_OF_SERVICE" && !location.areaDisabled) {
    return null;
  }

  if (!isBlocked) {
    return (
      <p className={`text-xs font-semibold ${location.zoneName ? "text-blue-700" : "text-amber-700"}`}>
        {location.zoneName
          ? `Service Zone: ${location.zoneName} (IN_SERVICE)`
          : "Outside local city zones — nearby experts willing to travel may still serve this request"}
      </p>
    );
  }

  const isDisabled = Boolean(location.areaDisabled);
  const normalizedState = (location.state || "").trim().toLowerCase();
  const isStateLive = Boolean(normalizedState) && (location.activeStates || []).some(
    (s) => String(s || "").trim().toLowerCase() === normalizedState
  );
  const distinctCity = location.city && location.city.trim().toLowerCase() !== normalizedState
    ? location.city.trim()
    : "";
  const distinctDistrict = location.district && location.district.trim().toLowerCase() !== normalizedState
    ? location.district.trim()
    : "";
  const areaLabel = distinctCity || distinctDistrict || location.state || "this area";

  let outOfServiceHeadline;
  if (isStateLive && !distinctCity) {
    outOfServiceHeadline = distinctDistrict
      ? `Services aren't mapped yet for this exact location in ${distinctDistrict}, ${location.state}`
      : `This exact location in ${location.state} is outside our currently mapped service zones`;
  } else if (isStateLive && distinctCity) {
    outOfServiceHeadline = `JalaDhar isn't live in ${distinctCity} (${location.state}) yet`;
  } else {
    outOfServiceHeadline = `JalaDhar isn't live in ${areaLabel} yet`;
  }

  return (
    <div className={`mt-2 rounded-xl border p-3.5 space-y-2.5 ${isDisabled ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"}`}>
      <div>
        <p className={`text-xs font-extrabold ${isDisabled ? "text-rose-900" : "text-amber-900"}`}>
          {isDisabled
            ? (location.unavailableMessage || `Services in ${areaLabel} are currently paused.`)
            : outOfServiceHeadline}
        </p>
        {location.activeStates?.length > 0 && (
          <p className={`text-[11px] mt-0.5 ${isDisabled ? "text-rose-800" : "text-amber-800"}`}>
            Currently live in: {location.activeStates.join(", ")}
          </p>
        )}
      </div>

      <AreaRequestForm
        location={location}
        category="EXPANSION_REQUEST"
        tone={isDisabled ? "rose" : "amber"}
        title="Request Survey / Notify Me when active here:"
        message={`Out-of-zone survey / expansion request for ${location.address || `${location.lat}, ${location.lng}`}`}
      />
    </div>
  );
}
