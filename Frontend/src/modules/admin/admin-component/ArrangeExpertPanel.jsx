import { useState } from "react";
import { Link } from "react-router-dom";
import { IoCallOutline, IoLocationOutline } from "react-icons/io5";
import {
    getInquiryNearestExperts,
    offerInquiryExpert,
    cancelInquiryExpertOffer,
} from "../../../services/inquiryApi";
import { useToast } from "../../../hooks/useToast";

const formatDate = (value) =>
    value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

const distanceText = (km, source) =>
    `${Number(km).toFixed(1)} km ${source === "ROAD" ? "by road" : "(straight-line estimate)"}`;

/**
 * For a "No Expert Nearby" request: shows the closest experts by road, even
 * beyond their radius, and lets admin offer one to the customer. The customer
 * can then book that expert near this spot for the days set in admin settings.
 */
export default function ArrangeExpertPanel({ inquiry, onUpdated }) {
    const toast = useToast();
    const [experts, setExperts] = useState(null);
    const [loading, setLoading] = useState(false);
    const [busyId, setBusyId] = useState(null);

    const offer = inquiry.expertOffer;
    const offerOpen = offer?.status === "OFFERED" && new Date(offer.expiresAt) > new Date();
    const offerExpired = offer?.status === "OFFERED" && !offerOpen;

    const loadExperts = async () => {
        try {
            setLoading(true);
            const res = await getInquiryNearestExperts(inquiry._id);
            setExperts(res.data?.experts || []);
        } catch (err) {
            toast.showError(err?.response?.data?.message || "Failed to find nearby experts");
        } finally {
            setLoading(false);
        }
    };

    const offerTo = async (expert) => {
        const note = expert.inRange ? "" : ` They are outside their ${expert.radiusKm} km radius, so call them first.`;
        if (!window.confirm(`Offer ${expert.name} to ${inquiry.name}?${note}`)) return;
        try {
            setBusyId(expert._id);
            const res = await offerInquiryExpert(inquiry._id, expert._id);
            onUpdated(res.data);
            toast.showSuccess(`${expert.name} offered. The customer has been notified.`);
        } catch (err) {
            toast.showError(err?.response?.data?.message || "Failed to offer expert");
        } finally {
            setBusyId(null);
        }
    };

    const withdraw = async () => {
        if (!window.confirm("Withdraw this offer? The customer will no longer be able to book this expert.")) return;
        try {
            setBusyId("withdraw");
            const res = await cancelInquiryExpertOffer(inquiry._id);
            onUpdated(res.data);
            toast.showSuccess("Offer withdrawn");
        } catch (err) {
            toast.showError(err?.response?.data?.message || "Failed to withdraw offer");
        } finally {
            setBusyId(null);
        }
    };

    return (
        <div className="space-y-2 rounded-xl border border-rose-200/70 bg-rose-50/40 px-3 py-2.5 text-xs">
            {offer?.status === "BOOKED" && (
                <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-emerald-700">
                        Booked and paid with {offer.vendor?.name || "the offered expert"}
                        {offer.booking && (
                            <>
                                {" · "}
                                <Link to={`/admin/bookings/${offer.booking}`} className="text-blue-600 hover:underline">
                                    View booking
                                </Link>
                            </>
                        )}
                    </p>
                    <button
                        type="button"
                        onClick={withdraw}
                        disabled={busyId === "withdraw"}
                        title="Use this if the booking was cancelled, so the customer can no longer book this expert outside their radius"
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                        Withdraw
                    </button>
                </div>
            )}
            {offerOpen && (
                <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-slate-800">
                        Offered: {offer.vendor?.name || "Expert"}
                        {offer.vendor?.phone ? ` (${offer.vendor.phone})` : ""}
                        {typeof offer.distanceKm === "number" ? ` · ${distanceText(offer.distanceKm, offer.distanceSource)}` : ""}
                        {` · customer can book until ${formatDate(offer.expiresAt)}`}
                    </p>
                    <button
                        type="button"
                        onClick={withdraw}
                        disabled={busyId === "withdraw"}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                        Withdraw
                    </button>
                </div>
            )}
            {offerExpired && (
                <p className="font-semibold text-amber-700">
                    Offer of {offer.vendor?.name || "an expert"} expired on {formatDate(offer.expiresAt)}. The customer did not book.
                </p>
            )}

            <>
                    <button
                        type="button"
                        onClick={loadExperts}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                        <IoLocationOutline />
                        {loading ? "Finding experts..." : experts ? "Refresh nearest experts" : "Find nearest experts"}
                    </button>

                    {experts && experts.length === 0 && (
                        <p className="text-slate-600">No approved expert has a map location yet.</p>
                    )}
                    {experts && experts.length > 0 && (
                        <ul className="divide-y divide-rose-100 rounded-lg border border-rose-100 bg-white">
                            {experts.map((expert) => {
                                const isOffered = offerOpen && String(offer.vendor?._id || offer.vendor) === String(expert._id);
                                return (
                                    <li key={expert._id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                                        <div className="min-w-0 flex-1">
                                            <p className="font-bold text-slate-900">
                                                {expert.name}
                                                {expert.expertId ? <span className="font-normal text-slate-500"> · {expert.expertId}</span> : null}
                                            </p>
                                            <p className="text-slate-600">
                                                {distanceText(expert.distanceKm, expert.distanceSource)}
                                                {" · "}radius {expert.radiusKm} km
                                                {[expert.district, expert.state].filter(Boolean).length > 0
                                                    ? ` · ${[expert.district, expert.state].filter(Boolean).join(", ")}`
                                                    : ""}
                                            </p>
                                            <div className="mt-0.5 flex flex-wrap gap-1">
                                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${expert.inRange ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
                                                    {expert.inRange ? "Within radius" : "Outside radius"}
                                                </span>
                                                {expert.isPaused && (
                                                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">Paused</span>
                                                )}
                                                {!expert.isOnline && !expert.isPaused && (
                                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">Offline</span>
                                                )}
                                            </div>
                                        </div>
                                        {expert.phone && (
                                            <a
                                                href={`tel:${expert.phone}`}
                                                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 font-bold text-blue-700 hover:bg-blue-100"
                                            >
                                                <IoCallOutline /> Call
                                            </a>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => offerTo(expert)}
                                            disabled={isOffered || busyId === expert._id}
                                            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                                        >
                                            {isOffered ? "Offered" : busyId === expert._id ? "Offering..." : "Offer to customer"}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
            </>
        </div>
    );
}
