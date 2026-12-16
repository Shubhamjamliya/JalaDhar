import api from "../../../services/api";
import { handleApiError } from "../../../utils/toastHelper";

// Where the expert is in onboarding, and the certificate of what they accepted
export default function AgreementCard({ vendor }) {
    const signed = vendor.agreement;
    const docsOk = vendor.isApproved || Boolean(signed) || ["VERIFIED_PENDING_AGREEMENT", "AWAITING_ACTIVATION"].includes(vendor.verificationStatus);
    const steps = [["Documents approved", docsOk], ["Agreement signed", Boolean(signed)], ["Account activated", vendor.isApproved]];

    const open = async () => {
        // Opened before the request so the browser does not block it as a popup
        const tab = window.open("", "_blank");
        try {
            const res = await api.get("/vendors/agreement/download-pdf", { params: { vendorId: vendor._id }, responseType: "text" });
            tab.location = URL.createObjectURL(new Blob([res.data], { type: "text/html" }));
        } catch (err) {
            tab?.close();
            handleApiError(err, "Failed to open the agreement");
        }
    };

    return (
        <div className="bg-white rounded-[12px] p-6 mb-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
            <h2 className="text-lg font-bold text-gray-800 mb-4">Expert Agreement &amp; Consent</h2>
            <div className="grid gap-2 sm:grid-cols-3 mb-4">
                {steps.map(([label, done], i) => (
                    <div key={label} className={`flex items-center gap-2 rounded-xl border p-3 text-sm font-bold ${done ? "bg-green-50 border-green-200 text-green-800" : "bg-slate-50 border-slate-200 text-slate-500"}`}>
                        <span className={`w-6 h-6 rounded-full text-xs flex items-center justify-center text-white ${done ? "bg-green-600" : "bg-slate-300"}`}>{done ? "✓" : i + 1}</span>
                        {label}
                    </div>
                ))}
            </div>
            {signed ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-gray-600">
                        Accepted version <b>{signed.version}</b> on <b>{new Date(signed.acceptedAt).toLocaleString("en-IN")}</b>
                        {signed.signed ? " with a drawn signature." : " by checkbox (no drawn signature)."}
                    </p>
                    <button type="button" onClick={open} className="px-4 py-2 rounded-[8px] bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer">
                        View / Download PDF
                    </button>
                </div>
            ) : (
                <p className="text-sm text-gray-500">
                    {docsOk ? "Waiting for the expert to sign the agreement in their app." : "The expert is asked to sign after you approve their documents."}
                </p>
            )}
        </div>
    );
}
