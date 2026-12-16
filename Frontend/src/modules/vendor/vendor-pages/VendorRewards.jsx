import { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
    IoShieldCheckmark,
    IoLockClosed,
    IoCheckmarkCircle,
    IoCloseOutline,
    IoLocationOutline,
    IoCallOutline,
    IoPersonOutline,
} from "react-icons/io5";
import { useVendorAuth } from "../../../contexts/VendorAuthContext";
import { useAuth } from "../../../contexts/AuthContext";
import { getDashboardStats } from "../../../services/vendorApi";
import { getUserBookings } from "../../../services/bookingApi";
import { useToast } from "../../../hooks/useToast";
import CustomDropdown from "../../shared/components/CustomDropdown";
import { getMyBenefits, submitBenefitRequest } from "../../../services/extrasApi";
import { handleApiError } from "../../../utils/toastHelper";

const OFFER_LABELS = { WELCOME_COUPON: "Expert Welcome Coupon", REFERRAL: "Referral Reward", MILESTONE: "Milestone Completion Bonus" };

const CLAIM_STATUS = { REQUESTED: "Claim sent, under review", APPROVED: "Approved, payment pending", COMPLETED: "Paid ✓" };

export default function VendorRewards() {
    const navigate = useNavigate();
    const location = useLocation();
    const toast = useToast();
    const vendorAuth = useVendorAuth();
    const userAuth = useAuth();
    const vendor = vendorAuth?.vendor;
    const user = userAuth?.user;

    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);

    // Interactive Modals
    const [showKitModal, setShowKitModal] = useState(false);
    const [showInsuranceModal, setShowInsuranceModal] = useState(false);

    // Kit Modal State
    const [selectedSize, setSelectedSize] = useState("L");
    const [kitSubmitted, setKitSubmitted] = useState(false);

    // Insurance Modal State
    const [nomineeName, setNomineeName] = useState("");
    const [nomineeRelation, setNomineeRelation] = useState("Spouse");
    const [nomineePhone, setNomineePhone] = useState("");
    const [insuranceAgreed, setInsuranceAgreed] = useState(false);
    const [insuranceSubmitted, setInsuranceSubmitted] = useState(false);

    const [offers, setOffers] = useState([]);
    const [requests, setRequests] = useState([]);
    const [platformSurveys, setPlatformSurveys] = useState(0);
    const tab = new URLSearchParams(location.search).get("tab") === "kit" ? "kit" : "offers";

    useEffect(() => {
        if (!vendor) return;
        getMyBenefits()
            .then(({ data }) => {
                setOffers(data.offers);
                setRequests(data.requests);
                setPlatformSurveys(data.completedSurveys);
                data.requests.forEach(({ type, details, status }) => {
                    if (type === "KIT") {
                        setKitSubmitted(status !== "REJECTED");
                        setSelectedSize(details.size);
                    } else if (type === "INSURANCE") {
                        setInsuranceSubmitted(status !== "REJECTED");
                        setNomineeName(details.nomineeName);
                        setNomineeRelation(details.nomineeRelation);
                        setNomineePhone(details.nomineePhone);
                    }
                });
            })
            .catch((err) => handleApiError(err, "Failed to load rewards"));
    }, [vendor]);

    useEffect(() => {
        const fetchStats = async () => {
            try {
                setLoading(true);
                if (vendor) {
                    const res = await getDashboardStats();
                    if (res?.success && res?.data?.stats) {
                        setStats(res.data.stats);
                    }
                } else {
                    const res = await getUserBookings({ limit: 100 });
                    if (res?.success && Array.isArray(res?.data?.bookings)) {
                        const completed = res.data.bookings.filter(
                            b => b.status === 'COMPLETED' || b.status === 'REPORT_UPLOADED'
                        ).length;
                        setStats({ completedBookings: completed });
                    }
                }
            } catch (err) {
                console.warn("Using fallback stats for rewards", err);
            } finally {
                setLoading(false);
            }
        };

        fetchStats();
    }, [vendor]);


    // Experts: only surveys completed on the platform count, the same rule the server applies
    const completedSurveys = vendor ? platformSurveys : Number(stats?.completedBookings) || 0;

    const TARGET_SURVEYS = 10;
    const isEligible = completedSurveys >= TARGET_SURVEYS;
    const remainingSurveys = Math.max(0, TARGET_SURVEYS - completedSurveys);
    const progressPercent = Math.min(100, Math.round((completedSurveys / TARGET_SURVEYS) * 100));

    const submitRequest = async (body, message, onDone) => {
        try {
            await submitBenefitRequest(body);
            toast.showSuccess(message);
            onDone();
        } catch (err) {
            handleApiError(err, "Failed to submit request");
        }
    };

    const claimOffer = async (offer) => {
        try {
            const res = await submitBenefitRequest({ type: "OFFER", offerId: offer._id });
            setRequests((prev) => [...prev.filter((r) => r.type !== res.data.request.type), res.data.request]);
            toast.showSuccess("Claim sent to admin");
        } catch (err) {
            handleApiError(err, "Failed to claim offer");
        }
    };

    const handleConfirmKit = (e) => {
        e.preventDefault();
        submitRequest({ type: "KIT", size: selectedSize }, "Kit dispatch request sent to admin", () => {
            setKitSubmitted(true);
            setShowKitModal(false);
        });
    };

    const handleConfirmInsurance = (e) => {
        e.preventDefault();
        if (!insuranceAgreed) {
            toast.showError("Please accept the insurance terms & conditions.");
            return;
        }
        submitRequest(
            { type: "INSURANCE", nomineeName, nomineeRelation, nomineePhone },
            "Insurance details sent to admin",
            () => {
                setInsuranceSubmitted(true);
                setShowInsuranceModal(false);
            }
        );
    };

    return (
        <div className="min-h-[calc(100dvh-var(--page-chrome,0px))] pb-2 -mt-2 sm:-mt-4">
            <div className="max-w-md mx-auto space-y-4">
                
                <h1 className="text-lg font-black text-slate-900 pt-2">Rewards &amp; Benefits</h1>

                {/* Progress towards kit and insurance */}
                <div className={`rounded-2xl p-4 border space-y-2 ${isEligible ? "bg-emerald-50 border-emerald-200" : "bg-white border-slate-100"}`}>
                    <div className="flex items-center justify-between text-sm font-black text-slate-900">
                        <span>{isEligible ? "Congratulations! You are eligible" : "Your progress"}</span>
                        <span>{completedSurveys} {isEligible ? "surveys" : `/ ${TARGET_SURVEYS}`}</span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full rounded-full bg-gradient-to-r from-[#2DD4BF] to-[#10B981] transition-all duration-700" style={{ width: `${progressPercent}%` }} />
                    </div>
                    <p className="text-xs text-slate-600">
                        {isEligible
                            ? "Your Expert Kit and Insurance are unlocked."
                            : `${remainingSurveys} more successful surveys to unlock Expert Kit and Insurance.`}
                    </p>
                </div>

                <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/60">
                    {[["offers", `Offers${offers.length ? ` (${offers.length})` : ""}`], ["kit", "Kit & Insurance"]].map(([id, label]) => (
                        <button key={id} type="button" role="tab" aria-selected={tab === id}
                            onClick={() => navigate(`${location.pathname}?tab=${id}`, { replace: true })}
                            className={`py-2 rounded-lg text-sm font-bold cursor-pointer ${tab === id ? "bg-white text-[#0A84FF] shadow-xs" : "text-slate-600"}`}>
                            {label}
                        </button>
                    ))}
                </div>

                {tab === "offers" && (offers.length === 0 ? (
                    <div className="rounded-2xl bg-white border border-slate-100 p-6 text-center">
                        <p className="text-sm font-bold text-slate-800">No offers right now</p>
                        <p className="text-xs text-slate-500 mt-1">New coupons and rewards will appear here.</p>
                    </div>
                ) : offers.map((offer) => (
                    <div key={offer._id} className="rounded-2xl bg-white p-4 border border-amber-200 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="text-[11px] font-black uppercase tracking-wider text-amber-600">{OFFER_LABELS[offer.type]}</p>
                                <h3 className="text-sm font-black text-slate-900 break-words">{offer.title}</h3>
                            </div>
                            {offer.amount > 0 && <span className="shrink-0 text-lg font-black text-emerald-600">₹{offer.amount}</span>}
                        </div>
                        {offer.description && <p className="text-xs text-slate-600 break-words">{offer.description}</p>}
                        {offer.code && (
                            <button type="button" className="w-full flex items-center justify-between rounded-lg border border-dashed border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold cursor-pointer"
                                onClick={() => navigator.clipboard?.writeText(offer.code).then(() => toast.showSuccess("Code copied"))}>
                                <span className="font-mono text-slate-800">{offer.code}</span>
                                <span className="text-amber-700">Copy</span>
                            </button>
                        )}
                        {offer.type === "MILESTONE" && offer.milestoneSurveys > 0 && (
                            <div className="space-y-1">
                                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                    <div className="h-full bg-amber-400" style={{ width: `${Math.min(100, (completedSurveys / offer.milestoneSurveys) * 100)}%` }} />
                                </div>
                                <p className="text-[11px] font-bold text-slate-600">{Math.min(completedSurveys, offer.milestoneSurveys)} / {offer.milestoneSurveys} surveys</p>
                            </div>
                        )}
                        <div className="flex items-center justify-between pt-1">
                            <p className="text-[11px] text-slate-400">Valid till {new Date(offer.validTill).toLocaleDateString("en-IN")}</p>
                            {(() => {
                                const claim = requests.find((r) => r.type === `OFFER_${offer._id}`);
                                if (claim && claim.status !== "REJECTED") {
                                    return <span className="text-xs font-bold text-emerald-700">{CLAIM_STATUS[claim.status]}</span>;
                                }
                                if (offer.type === "MILESTONE" && completedSurveys < offer.milestoneSurveys) {
                                    return <span className="text-xs font-bold text-slate-400">Locked</span>;
                                }
                                return (
                                    <button type="button" onClick={() => claimOffer(offer)}
                                        className="px-4 py-1.5 rounded-lg bg-[#0A84FF] text-white text-xs font-bold cursor-pointer">
                                        {claim ? "Claim again" : "Claim"}
                                    </button>
                                );
                            })()}
                        </div>
                    </div>
                )))}

                {tab === "kit" && (<>
                {requests.some((r) => !r.type.startsWith("OFFER_")) && (
                    <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-1">
                        {requests.filter((r) => !r.type.startsWith("OFFER_")).map(({ type, status, adminNote }) => (
                            <p key={type} className="text-xs font-bold text-slate-700">
                                {type === "KIT" ? "Welcome Kit" : "Insurance Kit"} request: {status}
                                {adminNote ? ` (${adminNote})` : ""}
                                {status === "REJECTED" ? ". You can submit it again." : ""}
                            </p>
                        ))}
                    </div>
                )}

                {/* ----------------- CARD 1: JALADHAARA EXPERT KIT ----------------- */}
                <div className="rounded-[24px] bg-white p-5 border border-slate-100 shadow-[0_2px_14px_rgba(0,0,0,0.03)] space-y-3.5 transition-all">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5">
                            {/* Gift Icon Box */}
                            <div className="w-13 h-13 rounded-2xl bg-[#FFF1F2] border border-rose-100 flex items-center justify-center shrink-0 shadow-2xs">
                                <span className="text-2xl select-none">🎁</span>
                            </div>

                            <div className="pt-0.5">
                                <h3 className="text-base font-black text-slate-900 tracking-tight">
                                    Jaladhaara Expert Kit
                                </h3>
                                <p className="text-xs font-medium text-slate-500 mt-1 leading-snug">
                                    {isEligible
                                        ? "Your Expert Kit will be dispatched soon after admin verification"
                                        : "Available after 10 successful surveys."}
                                </p>
                            </div>
                        </div>

                        {/* Status Badge / Lock */}
                        {isEligible ? (
                            <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <IoCheckmarkCircle className="text-sm text-emerald-600" />
                                Eligible
                            </span>
                        ) : (
                            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0" title="Locked until 10 surveys completed">
                                <IoLockClosed className="text-sm" />
                            </div>
                        )}
                    </div>

                    {/* Bullets with soft red dots */}
                    <div className="pl-1 space-y-2 pt-1">
                        <div className="flex items-center gap-2.5 text-xs font-bold text-slate-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                            <span>Jaladhaara T-shirt</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-xs font-bold text-slate-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                            <span>Jaladhaara Cap</span>
                        </div>
                    </div>

                    {/* Action Button (When Eligible) */}
                    {isEligible && (
                        <button
                            type="button"
                            onClick={() => setShowKitModal(true)}
                            className="w-full mt-2 py-3 px-4 rounded-xl bg-[#0A84FF] hover:bg-[#0070E0] active:scale-[0.99] text-white font-black text-xs sm:text-sm tracking-wide shadow-xs hover:shadow transition-all cursor-pointer flex items-center justify-center gap-2"
                        >
                            <span>{kitSubmitted ? "View Requested Kit Details" : "View Kit Details"}</span>
                        </button>
                    )}
                </div>

                {/* ----------------- CARD 2: INSURANCE ELIGIBILITY ----------------- */}
                <div className="rounded-[24px] bg-white p-5 border border-slate-100 shadow-[0_2px_14px_rgba(0,0,0,0.03)] space-y-3.5 transition-all">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5">
                            {/* Shield Icon Box */}
                            <div className="w-13 h-13 rounded-2xl bg-[#EFF6FF] border border-blue-100 flex items-center justify-center shrink-0 shadow-2xs">
                                <span className="text-2xl select-none">🛡️</span>
                            </div>

                            <div className="pt-0.5">
                                <h3 className="text-base font-black text-slate-900 tracking-tight">
                                    Insurance Eligibility
                                </h3>
                                {isEligible ? (
                                    <p className="text-xs font-medium text-slate-500 mt-1 leading-snug">
                                        Please complete the required documents for insurance enrollment.
                                    </p>
                                ) : null}
                            </div>
                        </div>

                        {/* Status Badge / Lock */}
                        {isEligible ? (
                            <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs">
                                <IoCheckmarkCircle className="text-sm text-emerald-600" />
                                Eligible
                            </span>
                        ) : (
                            <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0" title="Locked until 10 surveys completed">
                                <IoLockClosed className="text-sm" />
                            </div>
                        )}
                    </div>

                    {/* Bullets with soft blue dots */}
                    <div className="pl-1 space-y-2 pt-1">
                        {!isEligible && (
                            <div className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#0A84FF] shrink-0" />
                                <span>Eligible after 10 successful surveys</span>
                            </div>
                        )}
                        <div className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0A84FF] shrink-0" />
                            <span>Coverage for field work (as per policy)</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#0A84FF] shrink-0" />
                            <span>Subject to insurer&apos;s terms &amp; conditions</span>
                        </div>
                    </div>

                    {/* Action Button (When Eligible) */}
                    {isEligible && (
                        <button
                            type="button"
                            onClick={() => setShowInsuranceModal(true)}
                            className="w-full mt-2 py-3 px-4 rounded-xl bg-[#0A84FF] hover:bg-[#0070E0] active:scale-[0.99] text-white font-black text-xs sm:text-sm tracking-wide shadow-xs hover:shadow transition-all cursor-pointer flex items-center justify-center gap-2"
                        >
                            <span>{insuranceSubmitted ? "Update Insurance Details" : "Submit Details"}</span>
                        </button>
                    )}
                </div>

                </>)}
            </div>

            {/* ------------------------------------------------------------- */}
            {/* MODAL 1: VIEW KIT DETAILS & SIZE SELECTION                    */}
            {/* ------------------------------------------------------------- */}
            {showKitModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
                    <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                            <div className="flex items-center gap-2">
                                <span className="text-xl">🎁</span>
                                <h3 className="font-black text-slate-900 text-base">
                                    Jaladhaara Expert Kit
                                </h3>
                            </div>
                            <button
                                onClick={() => setShowKitModal(false)}
                                className="w-8 h-8 rounded-full bg-white hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer transition-colors"
                            >
                                <IoCloseOutline className="text-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleConfirmKit} className="p-5 space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="p-3.5 rounded-2xl bg-blue-50/50 border border-blue-100 text-center">
                                    <div className="text-3xl mb-1">👕</div>
                                    <h4 className="text-xs font-black text-slate-900">Official T-shirt</h4>
                                    <p className="text-[10px] text-slate-500 font-medium mt-0.5">Dry-Fit Breathable</p>
                                </div>
                                <div className="p-3.5 rounded-2xl bg-amber-50/50 border border-amber-100 text-center">
                                    <div className="text-3xl mb-1">🧢</div>
                                    <h4 className="text-xs font-black text-slate-900">Field Sun Cap</h4>
                                    <p className="text-[10px] text-slate-500 font-medium mt-0.5">UV Shield Embroidered</p>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-2">
                                    Select T-shirt Size
                                </label>
                                <div className="grid grid-cols-5 gap-2">
                                    {["S", "M", "L", "XL", "XXL"].map((sz) => (
                                        <button
                                            key={sz}
                                            type="button"
                                            onClick={() => setSelectedSize(sz)}
                                            className={`py-2.5 rounded-xl text-xs font-black border transition-all cursor-pointer ${
                                                selectedSize === sz
                                                    ? "bg-[#0A84FF] text-white border-[#0A84FF] shadow-xs scale-105"
                                                    : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                                            }`}
                                        >
                                            {sz}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                                <div className="flex items-center gap-1.5 font-bold text-slate-800">
                                    <IoLocationOutline className="text-sm text-[#0A84FF]" />
                                    <span>Shipping Address:</span>
                                </div>
                                <p className="text-slate-600 pl-5 text-[11px]">
                                    {vendor?.address?.city || vendor?.city || user?.city || user?.address || "Registered Address on profile"}
                                    {vendor?.address?.state ? `, ${vendor.address.state}` : (user?.state ? `, ${user.state}` : "")}
                                </p>
                                <p className="text-slate-400 pl-5 text-[10px]">
                                    Contact: {vendor?.phone || user?.phone || "Phone on file"}
                                </p>
                            </div>

                            <p className="text-[11px] text-slate-500 italic">
                                * Your Expert Kit will be dispatched soon after administrative verification of your completed surveys.
                            </p>

                            <button
                                type="submit"
                                className="w-full py-3 rounded-xl bg-[#0A84FF] hover:bg-[#0070E0] text-white font-black text-xs tracking-wide shadow-md transition-all active:scale-[0.98] cursor-pointer"
                            >
                                Confirm Kit Dispatch (Size {selectedSize})
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* ------------------------------------------------------------- */}
            {/* MODAL 2: SUBMIT INSURANCE ENROLLMENT DETAILS                  */}
            {/* ------------------------------------------------------------- */}
            {showInsuranceModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
                    <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                            <div className="flex items-center gap-2">
                                <span className="text-xl">🛡️</span>
                                <h3 className="font-black text-slate-900 text-base">
                                    Insurance Enrollment
                                </h3>
                            </div>
                            <button
                                onClick={() => setShowInsuranceModal(false)}
                                className="w-8 h-8 rounded-full bg-white hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer transition-colors"
                            >
                                <IoCloseOutline className="text-lg" />
                            </button>
                        </div>

                        <form onSubmit={handleConfirmInsurance} className="p-5 space-y-3.5">
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                                <span className="font-black">Field Work Cover: </span>
                                Accidental and emergency medical support while on verified groundwater survey visits.
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                    Nominee Full Name *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={nomineeName}
                                    onChange={(e) => setNomineeName(e.target.value)}
                                    placeholder="e.g. Priya Kumar"
                                    className="w-full px-3 py-2.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-[#0A84FF] focus:ring-2 focus:ring-blue-100"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Relationship *
                                    </label>
                                    <CustomDropdown
                                        size="sm"
                                        value={nomineeRelation}
                                        onChange={(val) => setNomineeRelation(val)}
                                        options={[
                                            { value: "Spouse", label: "Spouse" },
                                            { value: "Parent", label: "Parent" },
                                            { value: "Child", label: "Child" },
                                            { value: "Sibling", label: "Sibling" },
                                        ]}
                                        triggerClassName="border-slate-300"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Nominee Phone *
                                    </label>
                                    <input
                                        type="tel"
                                        required
                                        value={nomineePhone}
                                        onChange={(e) => setNomineePhone(e.target.value)}
                                        placeholder="10-digit number"
                                        className="w-full px-3 py-2.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:border-[#0A84FF]"
                                    />
                                </div>
                            </div>

                            <label className="flex items-start gap-2 pt-1 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={insuranceAgreed}
                                    onChange={(e) => setInsuranceAgreed(e.target.checked)}
                                    className="mt-0.5 rounded text-[#0A84FF] focus:ring-0 cursor-pointer"
                                />
                                <span className="text-[11px] text-slate-600 leading-tight">
                                    I confirm that the nominee details provided are accurate and I agree to the Jaladhaara Expert Group Insurance policy terms.
                                </span>
                            </label>

                            <button
                                type="submit"
                                className="w-full mt-2 py-3 rounded-xl bg-[#0A84FF] hover:bg-[#0070E0] text-white font-black text-xs tracking-wide shadow-md transition-all active:scale-[0.98] cursor-pointer"
                            >
                                Submit Insurance Enrollment
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
