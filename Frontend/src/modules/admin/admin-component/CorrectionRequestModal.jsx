import { useState } from "react";
import CustomDropdown from "../../shared/components/CustomDropdown";
import { CORRECTION_SECTIONS } from "../../../utils/correctionSections";

const QUICK_REASONS = [
    { label: "Low quality", text: "The uploaded image is blurry or not readable. Please re-upload a clear photo or scan." },
    { label: "Incorrect file", text: "The uploaded file is not the correct document. Please re-upload the right one." }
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
                    <CustomDropdown options={CORRECTION_SECTIONS} value={section} onChange={setSection} />
                </div>
                <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">Reason (the expert will see this)</label>
                    <div className="flex flex-wrap gap-2 mb-2">
                        {QUICK_REASONS.map((quick) => (
                            <button key={quick.label} type="button" onClick={() => setReason(quick.text)} className="px-3 py-1 rounded-full border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 cursor-pointer">
                                {quick.label}
                            </button>
                        ))}
                    </div>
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
