import { useEffect, useState } from "react";
import * as api from "../../../services/extrasApi";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";

// Offers are announcements on the expert's Rewards screen; the app does not pay them out
const TYPES = [
    {
        id: "WELCOME_COUPON", name: "Welcome coupon", label: "Welcome coupon",
        use: "A joining gift you announce to experts. They claim it from their app and you approve it.",
        titles: ["Welcome to Jaladhaara", "Joining bonus"]
    },
    {
        id: "REFERRAL", name: "Referral reward", label: "Referral reward",
        use: "Reward for bringing in another expert. The expert claims it; you check the referral and pay.",
        titles: ["Refer an expert and earn", "Invite a fellow geologist"]
    },
    {
        id: "MILESTONE", name: "Survey milestone", label: "Survey milestone",
        use: "Reward for completing a number of surveys. Each expert sees their own progress bar count.",
        titles: ["Survey champion bonus", "Milestone reward"]
    }
];
const DURATIONS = [["1", "1 month"], ["3", "3 months"], ["6", "6 months"], ["12", "1 year"]];
const AMOUNTS = [250, 500, 1000, 2000, 5000];
const input = "w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500";
const small = "px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer";

const day = (date) => new Date(date).toISOString().slice(0, 10);
const monthsFromNow = (months) => {
    const d = new Date();
    d.setMonth(d.getMonth() + Number(months));
    return day(d);
};
const emptyOffer = (type) => ({
    type, title: "", description: "", code: "", amount: 500,
    milestoneSurveys: type === "MILESTONE" ? 10 : 0, validFrom: day(new Date()), validTill: monthsFromNow(3), isActive: true
});
const statusOf = (o) => {
    if (!o.isActive) return ["Hidden", "bg-slate-100 text-slate-600"];
    if (new Date(o.validTill) < new Date()) return ["Expired", "bg-red-50 text-red-600"];
    if (new Date(o.validFrom) > new Date()) return ["Scheduled", "bg-amber-50 text-amber-700"];
    return ["Live", "bg-emerald-50 text-emerald-700"];
};
const show = (d) => new Date(d).toLocaleDateString("en-IN");

export default function OffersManager() {
    const toast = useToast();
    const [offers, setOffers] = useState(null);
    const [offer, setOffer] = useState(() => emptyOffer("WELCOME_COUPON"));
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState(false); // the form is shown only while creating or editing

    const load = () => api.getBenefitOffers()
        .then((res) => setOffers(res.data.offers))
        .catch((err) => { setOffers([]); handleApiError(err, "Failed to load offers"); });

    useEffect(() => { load(); }, []);

    const set = (changes) => setOffer((prev) => ({ ...prev, ...changes }));
    const type = TYPES.find((t) => t.id === offer.type);

    const run = async (action, message) => {
        setBusy(true);
        try {
            await action();
            toast.showSuccess(message);
            await load();
        } catch (err) {
            handleApiError(err, "Action failed");
        } finally {
            setBusy(false);
        }
    };

    const submit = (e) => {
        e.preventDefault();
        run(async () => {
            // Valid through the whole of the end date
            await api.saveBenefitOffer({ ...offer, validTill: `${offer.validTill.slice(0, 10)}T23:59:59` });
            setEditing(false);
        }, offer._id ? "Offer updated" : "Offer is now on the experts' Rewards screen");
    };

    return (
        <div className="space-y-4">
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
                <b>What this does:</b> a published offer appears on every expert's <b>Rewards &amp; Benefits</b> screen until its end date.
                The expert presses <b>Claim</b>, and the claim comes to <b>Claims &amp; Requests</b>. <b>No money moves automatically</b>; you pay the expert yourself.
            </div>

            {editing && (<>
            <div className="grid gap-3 sm:grid-cols-3">
                {TYPES.map((t) => (
                    <button key={t.id} type="button" onClick={() => setOffer((o) => ({ ...o, type: t.id, milestoneSurveys: t.id === "MILESTONE" ? o.milestoneSurveys || 10 : 0 }))}
                        className={`text-left rounded-2xl border p-4 cursor-pointer ${offer.type === t.id ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white"}`}>
                        <span className="block text-sm font-bold text-slate-900">{t.name}</span>
                        <span className="block text-xs text-slate-500 mt-1">{t.use}</span>
                    </button>
                ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-[1fr_300px] items-start">
                <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-200 p-4 grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-bold text-slate-600 sm:col-span-2">
                        Title *
                        <input required maxLength={120} list="offer-titles" placeholder="Pick or type a title" className={input}
                            value={offer.title} onChange={(e) => set({ title: e.target.value })} />
                        <datalist id="offer-titles">{type.titles.map((t) => <option key={t} value={t} />)}</datalist>
                    </label>
                    <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-600">Reward ₹</span>
                        {AMOUNTS.map((a) => (
                            <button key={a} type="button" onClick={() => set({ amount: a })}
                                className={`${small} ${Number(offer.amount) === a ? "!bg-blue-600 !text-white !border-blue-600" : ""}`}>{a}</button>
                        ))}
                        <input type="number" min="0" aria-label="Other amount" className={`${input} !w-28`} value={offer.amount}
                            onChange={(e) => set({ amount: e.target.value })} />
                    </div>
                    {offer.type === "MILESTONE" ? (
                        <label className="block text-xs font-bold text-slate-600">
                            Surveys to complete
                            <select className={input} value={offer.milestoneSurveys} onChange={(e) => set({ milestoneSurveys: Number(e.target.value) })}>
                                {[...new Set([5, 10, 25, 50, 100, offer.milestoneSurveys])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} surveys</option>)}
                            </select>
                        </label>
                    ) : (
                        <label className="block text-xs font-bold text-slate-600">
                            Coupon code (optional)
                            <input maxLength={30} className={`${input} uppercase`} value={offer.code} onChange={(e) => set({ code: e.target.value })} />
                        </label>
                    )}
                    <label className="block text-xs font-bold text-slate-600">
                        Runs for
                        <select className={input} value={DURATIONS.find(([m]) => monthsFromNow(m) === offer.validTill.slice(0, 10))?.[0] || ""}
                            onChange={(e) => e.target.value && set({ validTill: monthsFromNow(e.target.value) })}>
                            <option value="">Custom end date</option>
                            {DURATIONS.map(([m, text]) => <option key={m} value={m}>{text}</option>)}
                        </select>
                    </label>
                    <label className="block text-xs font-bold text-slate-600">
                        Starts
                        <input type="date" required className={input} value={offer.validFrom.slice(0, 10)} onChange={(e) => set({ validFrom: e.target.value })} />
                    </label>
                    <label className="block text-xs font-bold text-slate-600">
                        Ends
                        <input type="date" required min={offer.validFrom.slice(0, 10)} className={input} value={offer.validTill.slice(0, 10)} onChange={(e) => set({ validTill: e.target.value })} />
                    </label>
                    <label className="block text-xs font-bold text-slate-600 sm:col-span-2">
                        How to claim it (shown to the expert)
                        <textarea rows={2} maxLength={1000} placeholder="e.g. Press Claim after your first survey." className={input}
                            value={offer.description} onChange={(e) => set({ description: e.target.value })} />
                    </label>
                    <div className="flex gap-2 sm:col-span-2">
                        <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold disabled:bg-slate-200 cursor-pointer">
                            {offer._id ? "Update offer" : "Publish to experts"}
                        </button>
                        <button type="button" className={small} onClick={() => setEditing(false)}>Cancel</button>
                    </div>
                </form>

                <div>
                    <p className="text-xs font-bold text-slate-400 uppercase mb-2">What the expert sees</p>
                    <div className="rounded-3xl bg-white p-4 border border-amber-200 space-y-1.5">
                        <p className="text-[11px] font-black uppercase text-amber-600">{type.label}</p>
                        <h3 className="text-base font-black text-slate-900 break-words">{offer.title || "Offer title"}{Number(offer.amount) > 0 && ` · ₹${offer.amount}`}</h3>
                        {offer.description && <p className="text-xs text-slate-600 break-words">{offer.description}</p>}
                        {offer.type !== "MILESTONE" && offer.code && <p className="text-xs font-bold text-slate-800">Code: <span className="font-mono uppercase">{offer.code}</span></p>}
                        {offer.type === "MILESTONE" && <p className="text-xs font-bold text-slate-800">Progress: 0 / {offer.milestoneSurveys} surveys</p>}
                        <p className="text-[11px] text-slate-400">Valid till {show(offer.validTill)}</p>
                    </div>
                </div>
            </div>

            </>)}

            <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">All offers</h2>
                {!editing && (
                    <button type="button" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold cursor-pointer"
                        onClick={() => { setOffer(emptyOffer("WELCOME_COUPON")); setEditing(true); }}>
                        + Create offer
                    </button>
                )}
            </div>
            {offers?.length === 0 && <p className="text-sm text-slate-500">No offers yet. Experts see none on their Rewards screen.</p>}
            {(offers || []).map((o) => {
                const [status, color] = statusOf(o);
                return (
                    <div key={o._id} className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-3">
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-slate-800">
                                {o.title} · ₹{o.amount} <span className={`ml-1 text-[10px] px-2 py-0.5 rounded-full ${color}`}>{status}</span>
                            </p>
                            <p className="text-xs text-slate-500">{TYPES.find((t) => t.id === o.type)?.name} · {show(o.validFrom)} to {show(o.validTill)}</p>
                        </div>
                        <button type="button" className={small} disabled={busy}
                            onClick={() => run(() => api.saveBenefitOffer({ _id: o._id, isActive: !o.isActive }), o.isActive ? "Hidden from experts" : "Shown to experts")}>
                            {o.isActive ? "Hide" : "Show"}
                        </button>
                        <button type="button" className={small}
                            onClick={() => { setOffer({ ...emptyOffer(o.type), ...o, validFrom: o.validFrom.slice(0, 10), validTill: o.validTill.slice(0, 10) }); setEditing(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                            Edit
                        </button>
                        <button type="button" className={small}
                            onClick={() => window.confirm("Delete this offer permanently?") && run(() => api.deleteBenefitOffer(o._id), "Deleted")}>
                            Delete
                        </button>
                    </div>
                );
            })}
        </div>
    );
}
