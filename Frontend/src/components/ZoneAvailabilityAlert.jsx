import { useState } from "react";
import { submitContactInquiry } from "../services/inquiryApi";
import { useToast } from "../hooks/useToast";

/**
 * Shared availability / out-of-service / expansion-request alert card
 * rendered inside customer LocationPicker flows when a pin hits a
 * disabled State/City or lies outside active zones in Strict Mode.
 */
export default function ZoneAvailabilityAlert({ location }) {
  const toast = useToast();
  const [requestSent, setRequestSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [contact, setContact] = useState(() => {
    try {
      const savedUser = JSON.parse(localStorage.getItem("user") || "{}");
      return {
        name: savedUser?.name || "",
        mobile: savedUser?.phone || savedUser?.mobile || "",
        email: savedUser?.email || "",
      };
    } catch {
      return { name: "", mobile: "", email: "" };
    }
  });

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

  const handleSubmitRequest = async () => {
    if (!contact.name?.trim() || !contact.mobile?.trim() || !contact.email?.trim()) {
      toast.showError("Please enter Name, Mobile, and Email to send a request");
      return;
    }
    try {
      setSubmitting(true);
      await submitContactInquiry({
        name: contact.name.trim(),
        mobile: contact.mobile.trim(),
        email: contact.email.trim(),
        userType: "Customer / User",
        inquiryCategory: "EXPANSION_REQUEST",
        locationContext: {
          city: location.city || null,
          state: location.state || null,
          address: location.address || null,
          lat: location.lat,
          lng: location.lng,
        },
        message: `Out-of-zone survey / expansion request for ${location.address || `${location.lat}, ${location.lng}`}`,
      });
      setRequestSent(true);
      toast.showSuccess("Expansion & survey request sent to admin!");
    } catch (err) {
      toast.showError(err?.response?.data?.message || "Failed to send request");
    } finally {
      setSubmitting(false);
    }
  };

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

      {requestSent ? (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
          Request sent! Our operations team received your location and will contact you if a specialist can visit or when we launch here.
        </div>
      ) : (
        <div className={`space-y-2 pt-1 border-t ${isDisabled ? "border-rose-200/70" : "border-amber-200/70"}`}>
          <p className={`text-[11px] font-bold ${isDisabled ? "text-rose-900" : "text-amber-900"}`}>
            Request Survey / Notify Me when active here:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Your Name *"
              value={contact.name}
              onChange={(e) => setContact((p) => ({ ...p, name: e.target.value }))}
              className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
            />
            <input
              type="tel"
              placeholder="10-digit Mobile *"
              value={contact.mobile}
              onChange={(e) => setContact((p) => ({ ...p, mobile: e.target.value }))}
              className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
            />
            <input
              type="email"
              placeholder="Email *"
              value={contact.email}
              onChange={(e) => setContact((p) => ({ ...p, email: e.target.value }))}
              className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmitRequest}
            className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
          >
            {submitting ? "Sending Request..." : "Request Survey / Notify Me"}
          </button>
        </div>
      )}
    </div>
  );
}
