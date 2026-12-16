import { useState } from "react";
import { submitSiteReview } from "../../../services/extrasApi";

const EMPTY = { name: "", role: "USER", place: "", rating: 5, text: "" };
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A84FF]";

/** Lets users and experts review the website. Reviews appear once an admin approves them. */
export default function ReviewForm() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState("");
  const [sending, setSending] = useState(false);

  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      const res = await submitSiteReview({ ...form, rating: Number(form.rating) });
      setStatus(res.message);
      setForm(EMPTY);
      setOpen(false);
    } catch (err) {
      setStatus(err.response?.data?.message || "Could not send your review. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto mt-8 text-center">
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setStatus(""); }} className="px-5 py-2.5 rounded-full bg-[var(--color-primary)] text-white text-sm font-bold cursor-pointer">
          Write a review
        </button>
      ) : (
        <form onSubmit={submit} className="text-left space-y-3 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required maxLength={60} placeholder="Your name" aria-label="Your name" value={form.name} onChange={set("name")} className={inputClass} />
            <input maxLength={60} placeholder="Village / City" aria-label="Village or city" value={form.place} onChange={set("place")} className={inputClass} />
            <select aria-label="I am" value={form.role} onChange={set("role")} className={inputClass}>
              <option value="USER">I am a user</option>
              <option value="EXPERT">I am an expert</option>
            </select>
            <select aria-label="Rating" value={form.rating} onChange={set("rating")} className={inputClass}>
              {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}</option>)}
            </select>
          </div>
          <textarea required minLength={10} maxLength={600} rows={3} placeholder="Your review" aria-label="Your review" value={form.text} onChange={set("text")} className={inputClass} />
          <div className="flex gap-2">
            <button type="submit" disabled={sending} className="px-5 py-2.5 rounded-xl bg-[var(--color-primary)] text-white text-sm font-bold cursor-pointer disabled:opacity-60">
              {sending ? "Sending..." : "Submit review"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 cursor-pointer">
              Cancel
            </button>
          </div>
        </form>
      )}
      {status && <p role="status" className="mt-3 text-sm font-semibold text-slate-700">{status}</p>}
    </div>
  );
}
