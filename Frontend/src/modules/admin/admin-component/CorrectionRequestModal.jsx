import { useState } from "react";
import CustomDropdown from "../../shared/components/CustomDropdown";

const SECTION_OPTIONS = [
    { value: "basic", label: "Basic Information" },
    { value: "qualification", label: "Qualification" },
    { value: "training", label: "Instrumentation" },
    { value: "address", label: "Survey Areas & Availability Timings" },
    { value: "kyc", label: "KYC & Bank Details" }
];

export default function CorrectionRequestModal({ isOpen, onClose, onSubmit }) {
    const [section, setSection] = useState("kyc");
    const [reason, setReason] = useState("");
    const [saving, setSaving] = useState(false);

    if (!isOpen) return null;

    const valid = reason.trim().length >= 10;

    const handleSubmit = async () => {
        setSaving(true);
        try {
            await onSubmit({ section, reason: reason.trim() });
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4 shadow-xl">
                <h3 className="text-lg font-bold text-gray-900">Request Correction</h3>
                <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">Section</label>
                    <CustomDropdown options={SECTION_OPTIONS} value={section} onChange={setSection} />
                </div>
                <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">Reason (the expert will see this)</label>
                    <textarea
                        rows={4}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="At least 10 characters"
                        className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-500"
                    />
                </div>
                <div className="flex justify-end gap-2">
                    <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700">
                        Cancel
                    </button>
                    <button type="button" onClick={handleSubmit} disabled={!valid || saving} className="px-4 py-2 rounded-xl bg-amber-500 text-white text-sm font-semibold disabled:opacity-50">
                        {saving ? "Sending..." : "Send to Expert"}
                    </button>
                </div>
            </div>
        </div>
    );
}
