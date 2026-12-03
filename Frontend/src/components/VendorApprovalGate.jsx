import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { IoLockClosedOutline } from "react-icons/io5";
import { getVendorProfile } from "../services/vendorApi";
import LoadingSpinner from "../modules/shared/components/LoadingSpinner";

/**
 * Shows a locked screen until the expert has been approved.
 * Anyone approved before (approvedAt) keeps access, so earnings are never locked away.
 * Screen-level only: it does not replace server permission checks.
 */
export default function VendorApprovalGate({ section, requireAcceptedBooking = false, children }) {
    const navigate = useNavigate();
    const [data, setData] = useState(undefined); // undefined = loading, null = check failed

    useEffect(() => {
        let active = true;
        getVendorProfile()
            .then((res) => active && setData(res.success ? res.data : null))
            .catch(() => active && setData(null));
        return () => {
            active = false;
        };
    }, []);

    if (data === undefined) return <LoadingSpinner />;

    const vendor = data?.vendor;
    // If the check fails, let the page load and report its own errors
    if (!vendor) return children;

    const isApproved = Boolean(vendor.isApproved || vendor.approvedAt);
    const hasAcceptedBooking = Boolean(data?.hasAcceptedBooking ?? vendor.hasAcceptedBooking);

    if (requireAcceptedBooking ? hasAcceptedBooking : isApproved) {
        return children;
    }

    const needsAction = ["INCOMPLETE", "MORE_DOCS_NEEDED"].includes(vendor.verificationStatus);
    const isRejected = vendor.verificationStatus === "REJECTED";

    if (requireAcceptedBooking) {
        return (
            <div className="max-w-md mx-auto my-10 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xs">
                <IoLockClosedOutline className="mx-auto text-4xl text-[#0A84FF]" />
                <h2 className="mt-3 text-base font-extrabold text-slate-900">
                    {section} activates after you accept a booking
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                    {isApproved
                        ? "Accept your first survey booking from Bookings to activate your Wallet and track payouts."
                        : needsAction
                        ? "Complete your profile, get verified, and accept your first booking to activate your Wallet."
                        : isRejected
                        ? "Your application was not approved. Check your profile for details."
                        : "Once your account is verified and you accept your first booking, your Wallet will open here."}
                </p>
                <button
                    type="button"
                    onClick={() =>
                        navigate(
                            isRejected
                                ? "/vendor/profile"
                                : needsAction
                                ? "/vendor/complete-profile"
                                : "/vendor/bookings"
                        )
                    }
                    className="mt-4 px-5 py-2.5 rounded-xl bg-[#0A84FF] text-white text-sm font-extrabold cursor-pointer"
                >
                    {isRejected ? "View Profile" : needsAction ? "Continue Profile" : "Go to Bookings"}
                </button>
            </div>
        );
    }

    return (
        <div className="max-w-md mx-auto my-10 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xs">
            <IoLockClosedOutline className="mx-auto text-4xl text-[#0A84FF]" />
            <h2 className="mt-3 text-base font-extrabold text-slate-900">{section} opens after approval</h2>
            <p className="mt-1.5 text-sm text-slate-600">
                {needsAction
                    ? "Complete your profile to start earning from surveys."
                    : isRejected
                    ? "Your application was not approved. Check your profile for details."
                    : "We're reviewing your details."}
            </p>
            {(needsAction || isRejected) && (
                <button
                    type="button"
                    onClick={() => navigate(needsAction ? "/vendor/complete-profile" : "/vendor/profile")}
                    className="mt-4 px-5 py-2.5 rounded-xl bg-[#0A84FF] text-white text-sm font-extrabold cursor-pointer"
                >
                    {needsAction ? "Continue Profile" : "View Profile"}
                </button>
            )}
        </div>
    );
}
