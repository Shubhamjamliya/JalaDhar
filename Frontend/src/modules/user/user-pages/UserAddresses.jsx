import { useEffect, useState } from "react";
import PageContainer from "../../shared/components/PageContainer";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import { getSavedAddresses, saveSavedAddresses } from "../../../services/userApi";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";

const EMPTY = { label: "Home", village: "", mandal: "", district: "", state: "", pincode: "" };
const FIELDS = [["village", "Village / Street *"], ["mandal", "Mandal"], ["district", "District *"], ["state", "State *"], ["pincode", "Pincode"]];
const input = "w-full px-3 py-2 rounded-lg border border-gray-200 text-sm outline-none focus:border-blue-500";

export default function UserAddresses() {
    const toast = useToast();
    const [list, setList] = useState(null);
    const [form, setForm] = useState(null); // { index, ...address }; index -1 adds a new one
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        getSavedAddresses()
            .then((res) => setList(res.data.addresses))
            .catch((err) => handleApiError(err, "Failed to load addresses"));
    }, []);

    const save = async (next, message) => {
        setBusy(true);
        try {
            const res = await saveSavedAddresses(next);
            setList(res.data.addresses);
            setForm(null);
            toast.showSuccess(message);
        } catch (err) {
            handleApiError(err, "Failed to save address");
        } finally {
            setBusy(false);
        }
    };

    const submit = (e) => {
        e.preventDefault();
        const { index, ...address } = form;
        const old = list[index];
        if (old && ["village", "district", "state"].some((k) => old[k] !== address[k])) {
            delete address.lat;
            delete address.lng;
        }
        save(index < 0 ? [...list, address] : list.map((a, i) => (i === index ? address : a)), "Address saved");
    };

    if (!list) return <LoadingSpinner message="Loading addresses..." />;

    return (
        <PageContainer>
            <div className="max-w-md mx-auto space-y-3 pb-2">
                <h1 className="text-lg font-black text-slate-900">My Addresses</h1>

                {form ? (
                    <form onSubmit={submit} className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
                        <div className="flex gap-2">
                            {["Home", "Farm", "Other"].map((label) => (
                                <button key={label} type="button" onClick={() => setForm({ ...form, label })}
                                    className={`px-4 py-1.5 rounded-full text-xs font-bold ${form.label === label ? "bg-[#0A84FF] text-white" : "bg-slate-100 text-slate-600"}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            {FIELDS.map(([key, text]) => (
                                <label key={key} className={`text-xs font-bold text-slate-600 ${key === "village" ? "col-span-2" : ""}`}>
                                    {text}
                                    <input className={input} value={form[key] || ""} required={text.endsWith("*")}
                                        inputMode={key === "pincode" ? "numeric" : undefined}
                                        pattern={key === "pincode" ? "[0-9]{6}" : undefined}
                                        maxLength={key === "pincode" ? 6 : 80}
                                        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
                                </label>
                            ))}
                        </div>
                        <div className="flex gap-2">
                            <button type="submit" disabled={busy} className="flex-1 h-10 rounded-xl bg-[#0A84FF] text-white text-sm font-bold disabled:bg-slate-200">
                                {busy ? "Saving..." : "Save Address"}
                            </button>
                            <button type="button" onClick={() => setForm(null)} className="px-4 h-10 rounded-xl bg-slate-100 text-slate-600 text-sm font-bold">Cancel</button>
                        </div>
                    </form>
                ) : (
                    <>
                        {list.map((a, index) => (
                            <div key={a._id} className="bg-white rounded-2xl border border-gray-100 p-3">
                                <p className="text-sm font-bold text-gray-900">
                                    {a.label}
                                    {a.isDefault && <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-600">Default</span>}
                                </p>
                                <p className="text-xs text-gray-500 mt-0.5">{[a.village, a.mandal, a.district, a.state, a.pincode].filter(Boolean).join(", ")}</p>
                                <div className="flex gap-4 mt-2 text-xs font-bold">
                                    <button type="button" onClick={() => setForm({ ...EMPTY, ...a, index })} className="text-blue-600">Edit</button>
                                    {!a.isDefault && (
                                        <button type="button" disabled={busy} className="text-slate-600"
                                            onClick={() => save(list.map((x, i) => ({ ...x, isDefault: i === index })), "Default address updated")}>
                                            Set default
                                        </button>
                                    )}
                                    <button type="button" disabled={busy} className="text-red-500"
                                        onClick={() => window.confirm("Delete this address?") && save(list.filter((_, i) => i !== index), "Address deleted")}>
                                        Delete
                                    </button>
                                </div>
                            </div>
                        ))}
                        {list.length === 0 && <p className="text-sm text-gray-500">No saved addresses yet.</p>}
                        {list.length < 10 && (
                            <button type="button" onClick={() => setForm({ ...EMPTY, index: -1 })}
                                className="w-full h-11 rounded-xl border border-dashed border-blue-300 text-blue-600 text-sm font-bold">
                                + Add New Address
                            </button>
                        )}
                    </>
                )}
            </div>
        </PageContainer>
    );
}
