import { useState } from "react";
import { submitContactInquiry } from "../services/inquiryApi";
import { useToast } from "../hooks/useToast";

const readSavedUser = () => {
    try {
        const saved = JSON.parse(localStorage.getItem("user") || "{}");
        return { name: saved?.name || "", mobile: saved?.phone || saved?.mobile || "", email: saved?.email || "" };
    } catch {
        return { name: "", mobile: "", email: "" };
    }
};

/**
 * Sends the customer's pinned location to admin as an inquiry.
 * category: EXPANSION_REQUEST (State not open) or NO_EXPERT_NEARBY (open, but no expert in range)
 */
export default function AreaRequestForm({ location, category, title, message, tone = "amber" }) {
    const toast = useToast();
    const [contact, setContact] = useState(readSavedUser);
    const [submitting, setSubmitting] = useState(false);
    const [sent, setSent] = useState(false);

    const colors = tone === "rose"
        ? { border: "border-rose-200/70", text: "text-rose-900" }
        : { border: "border-amber-200/70", text: "text-amber-900" };

    const submit = async () => {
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
                inquiryCategory: category,
                locationContext: {
                    city: location?.city || location?.district || null,
                    state: location?.state || null,
                    address: location?.address || null,
                    lat: location?.lat,
                    lng: location?.lng,
                },
                message: message || `Survey request for ${location?.address || `${location?.lat}, ${location?.lng}`}`,
            }, { asCustomer: true });
            setSent(true);
            toast.showSuccess("Request sent! Our team will contact you.");
        } catch (err) {
            toast.showError(err?.response?.data?.message || "Failed to send request");
        } finally {
            setSubmitting(false);
        }
    };

    if (sent) {
        return (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
                Request sent! Our team has your location and will contact you when an expert can visit.
            </div>
        );
    }

    const input = "rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500";
    return (
        <div className={`space-y-2 pt-1 border-t ${colors.border} text-left`}>
            <p className={`text-[11px] font-bold ${colors.text}`}>{title}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input type="text" placeholder="Your Name *" value={contact.name}
                    onChange={(e) => setContact((p) => ({ ...p, name: e.target.value }))} className={input} />
                <input type="tel" placeholder="10-digit Mobile *" value={contact.mobile}
                    onChange={(e) => setContact((p) => ({ ...p, mobile: e.target.value }))} className={input} />
                <input type="email" placeholder="Email *" value={contact.email}
                    onChange={(e) => setContact((p) => ({ ...p, email: e.target.value }))} className={input} />
            </div>
            <button type="button" disabled={submitting} onClick={submit}
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors disabled:opacity-50">
                {submitting ? "Sending Request..." : "Request a Survey"}
            </button>
        </div>
    );
}

/** Shown when the customer's area is open but no expert's radius reaches them */
export function NoExpertNearby({ location }) {
    if (!location?.lat || !location?.lng) {
        return (
            <p className="mt-2 text-xs font-semibold text-gray-500">
                Set your survey location to see experts near you.
            </p>
        );
    }
    return (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2.5 text-left">
            <p className="text-xs font-extrabold text-amber-900">
                No experts near you yet. Send us your request and we&apos;ll contact you.
            </p>
            <AreaRequestForm
                location={location}
                category="NO_EXPERT_NEARBY"
                title="Request a survey at this location:"
                message={`No expert in range for ${location.address || `${location.lat}, ${location.lng}`}`}
            />
        </div>
    );
}
