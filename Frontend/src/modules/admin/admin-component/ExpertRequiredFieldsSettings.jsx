import { useEffect, useState } from "react";
import { getAllSettings, updateMultipleSettings } from "../../../services/adminApi";
import { useToast } from "../../../hooks/useToast";

const SETTING_KEY = "EXPERT_OPTIONAL_FIELDS";

const FIELDS = [
    { key: "gender", label: "Gender" },
    { key: "dob", label: "Date of Birth" },
    { key: "bloodGroup", label: "Blood Group" },
    { key: "designation", label: "Designation" },
    { key: "profilePicture", label: "Latest Passport Photo / Selfie" },
    { key: "equipmentPhoto", label: "Equipment Photo" },
    { key: "surveyPhotos", label: "Survey Photos (minimum 3)" }
];

export default function ExpertRequiredFieldsSettings() {
    const toast = useToast();
    const [optional, setOptional] = useState(null); // null until loaded
    const [saving, setSaving] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);

    useEffect(() => {
        getAllSettings()
            .then((res) => {
                if (!res.success) return setLoadFailed(true);
                const value = res.data?.settings?.find((s) => s.key === SETTING_KEY)?.value;
                setOptional(Array.isArray(value) ? value.filter((k) => k !== "email") : []);
            })
            .catch(() => setLoadFailed(true));
    }, []);

    const toggle = (key) =>
        setOptional((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

    const save = async () => {
        setSaving(true);
        try {
            const res = await updateMultipleSettings([
                { key: SETTING_KEY, value: optional, label: "Optional Expert Registration Fields", type: "json", category: "general" }
            ]);
            if (res.success) toast.showSuccess("Expert registration fields saved");
            else toast.showError(res.message || "Could not save");
        } catch (err) {
            toast.showError(err.response?.data?.message || "Could not save");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm mb-6">
            <h3 className="text-base font-bold text-gray-900">Expert Registration: Required Fields</h3>
            <p className="text-xs text-gray-500 mt-1">
                Ticked fields are compulsory before an expert can submit. Untick a field to make it optional.
            </p>

            {loadFailed && <p className="text-xs text-red-600 mt-3">Could not load this setting. Refresh the page.</p>}

            {optional && (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">
                        {FIELDS.map((field) => (
                            <label key={field.key} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                                <input type="checkbox" checked={!optional.includes(field.key)} onChange={() => toggle(field.key)} />
                                {field.label}
                            </label>
                        ))}
                    </div>
                    <button
                        type="button"
                        onClick={save}
                        disabled={saving}
                        className="mt-4 px-4 py-2 rounded-xl bg-[#0A84FF] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                    >
                        {saving ? "Saving..." : "Save Fields"}
                    </button>
                </>
            )}
        </div>
    );
}
