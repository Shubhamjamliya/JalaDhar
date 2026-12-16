import { useState } from "react";
import { submitSiteReview } from "../../../services/extrasApi";

const EMPTY = { name: "", role: "USER", place: "", rating: 5, text: "" };
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0A84FF]";

const ROLES = [["USER", "I am a user"], ["EXPERT", "I am an expert"]];
const RATINGS = [[5, "Excellent"], [4, "Good"], [3, "Average"], [2, "Poor"], [1, "Very poor"]].map(([n, word]) => [
  n,
  <span key={n}><span className="text-amber-400 tracking-wide">{"★".repeat(n)}</span><span className="text-slate-200 tracking-wide">{"★".repeat(5 - n)}</span><span className="ml-2 text-slate-600">{word}</span></span>
]);

// Styled replacement for <select>, whose open list cannot be themed
function Dropdown({ label, value, options, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button type="button" aria-label={label} aria-haspopup="listbox" aria-expanded={open}
        onClick={(e) => { e.currentTarget.focus(); setOpen(!open); }}
        className={`${inputClass} flex items-center justify-between gap-2 text-left cursor-pointer`}>
        {options.find(([v]) => v === value)?.[1]}
        <span aria-hidden="true" className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <ul role="listbox" className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
          {options.map(([v, text]) => (
            <li key={v} role="option" aria-selected={v === value}>
              <button type="button" onClick={(e) => { e.currentTarget.focus(); onChange(v); setOpen(false); }}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm cursor-pointer hover:bg-slate-50 ${v === value ? "bg-blue-50 font-bold" : ""}`}>
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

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
            <Dropdown label="I am" value={form.role} options={ROLES} onChange={(role) => setForm((prev) => ({ ...prev, role }))} />
            <Dropdown label="Rating" value={form.rating} options={RATINGS} onChange={(rating) => setForm((prev) => ({ ...prev, rating }))} />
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
