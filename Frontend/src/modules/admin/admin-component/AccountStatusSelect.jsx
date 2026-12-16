import { useState } from "react";
import { setAccountStatus } from "../../../services/adminApi";
import { useAdminAuth } from "../../../contexts/AdminAuthContext";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";

const OPTIONS = [["ACTIVE", "Active"], ["ON_HOLD", "On hold"], ["SUSPENDED", "Suspended"], ["REMOVED", "Removed"]];

/** Super Admin control over an expert ("vendors") or user ("users") account. */
export default function AccountStatusSelect({ type, account, onChanged }) {
    const { admin } = useAdminAuth();
    const toast = useToast();
    const [saving, setSaving] = useState(false);

    if (!["SUPER_ADMIN", "ADMIN"].includes(admin?.role)) return null;

    const current = account.accountStatus || (account.isActive ? "ACTIVE" : "SUSPENDED");

    const change = async (e) => {
        const status = e.target.value;
        const label = OPTIONS.find(([value]) => value === status)[1];
        if (!window.confirm(`Set this account to "${label}"?`)) return;
        try {
            setSaving(true);
            await setAccountStatus(type, account._id, status);
            toast.showSuccess("Account updated");
            await onChanged?.();
        } catch (err) {
            handleApiError(err, "Failed to update account");
        } finally {
            setSaving(false);
        }
    };

    return (
        <select
            aria-label="Account status"
            value={current}
            onChange={change}
            disabled={saving}
            className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs font-bold text-gray-700 cursor-pointer"
        >
            {OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
    );
}
