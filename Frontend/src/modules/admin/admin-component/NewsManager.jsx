import { useEffect, useState } from "react";
import * as api from "../../../services/extrasApi";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";

// One entry per kind of card the landing page can show under "Latest News"
const SECTIONS = [
    { id: "PRESS", name: "In the news", help: "A newspaper article or announcement, with an optional photo and link." },
    { id: "PHOTO", name: "Latest photograph", help: "A photo from the field with a short caption." },
    { id: "WELCOME", name: "Expert welcome", help: "Introduce a new expert. Pick the name and the rest fills in." }
];
const HEADLINES = {
    PRESS: ["Jaladhaara in the news", "New service launched", "Important announcement", "Award and recognition"],
    PHOTO: ["Survey in progress", "Borewell point marked", "Water struck successfully", "Our expert team at work"],
    WELCOME: []
};
const EMPTY = { category: "PRESS", title: "", body: "", imageUrl: "", linkUrl: "", isActive: true };
const input = "w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500";
const small = "px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer";

export default function NewsManager() {
    const toast = useToast();
    const [posts, setPosts] = useState(null);
    const [experts, setExperts] = useState([]);
    const [post, setPost] = useState(EMPTY);
    const [busy, setBusy] = useState("");

    const load = () => api.getAdminSiteContent()
        .then((res) => setPosts(res.data.posts))
        .catch((err) => { setPosts([]); handleApiError(err, "Failed to load news"); });

    useEffect(() => {
        load();
        api.getNewsExperts().then((res) => setExperts(res.data.experts)).catch((err) => handleApiError(err, "Failed to load experts"));
    }, []);

    const set = (changes) => setPost((prev) => ({ ...prev, ...changes }));

    const pickExpert = (id) => {
        const e = experts.find((x) => x._id === id);
        if (!e) return;
        const about = [e.designation, e.address?.city && `from ${e.address.city}`].filter(Boolean).join(" ");
        set({
            title: `Welcome ${e.name}`,
            body: `${e.name}${about ? `, ${about},` : ""} has joined Jaladhaara as a groundwater expert.`,
            imageUrl: e.profilePicture || ""
        });
    };

    const upload = async (file) => {
        if (!file) return;
        setBusy("upload");
        try {
            set({ imageUrl: (await api.uploadNewsImage(file)).data.url });
        } catch (err) {
            handleApiError(err, "Failed to upload image");
        } finally {
            setBusy("");
        }
    };

    const run = async (action, message) => {
        setBusy("save");
        try {
            await action();
            toast.showSuccess(message);
            await load();
        } catch (err) {
            handleApiError(err, "Action failed");
        } finally {
            setBusy("");
        }
    };

    const submit = (e) => {
        e.preventDefault();
        if (post.category === "PHOTO" && !post.imageUrl) return toast.showError("Upload a photo first");
        run(async () => {
            await api.saveLandingPost(post);
            setPost({ ...EMPTY, category: post.category });
        }, post._id ? "Post updated" : "Published on the website");
    };

    const section = SECTIONS.find((s) => s.id === post.category);
    const count = (id) => (posts || []).filter((p) => p.category === id && p.isActive).length;

    return (
        <div className="space-y-4">
            <p className="text-sm text-slate-500">
                Posts appear under <b>Latest News</b> on the website home page, newest first. The section stays hidden until something is published.
            </p>

            <div className="grid gap-3 sm:grid-cols-3">
                {SECTIONS.map((s) => (
                    <button key={s.id} type="button" onClick={() => setPost({ ...EMPTY, category: s.id })}
                        className={`text-left rounded-2xl border p-4 cursor-pointer ${post.category === s.id ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white"}`}>
                        <span className="flex justify-between text-sm font-bold text-slate-900">{s.name}<span className="text-xs text-slate-400">{count(s.id)} live</span></span>
                        <span className="block text-xs text-slate-500 mt-1">{s.help}</span>
                    </button>
                ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-[1fr_300px] items-start">
                <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                    {post.category === "WELCOME" && (
                        <label className="block text-xs font-bold text-slate-600">
                            Expert
                            <select className={input} value="" onChange={(e) => pickExpert(e.target.value)}>
                                <option value="">{experts.length ? "Select an expert..." : "No activated experts yet"}</option>
                                {experts.map((e) => <option key={e._id} value={e._id}>{e.name}{e.address?.city ? ` - ${e.address.city}` : ""}</option>)}
                            </select>
                        </label>
                    )}
                    {HEADLINES[post.category].length > 0 && (
                        <label className="block text-xs font-bold text-slate-600">
                            Quick headline
                            <select className={input} value="" onChange={(e) => e.target.value && set({ title: e.target.value })}>
                                <option value="">Choose a ready headline...</option>
                                {HEADLINES[post.category].map((h) => <option key={h}>{h}</option>)}
                            </select>
                        </label>
                    )}
                    <label className="block text-xs font-bold text-slate-600">
                        Headline *
                        <input required maxLength={160} className={input} value={post.title} onChange={(e) => set({ title: e.target.value })} />
                    </label>
                    <label className="block text-xs font-bold text-slate-600">
                        {post.category === "PHOTO" ? "Caption" : "Short text"}
                        <textarea rows={3} maxLength={1500} className={input} value={post.body} onChange={(e) => set({ body: e.target.value })} />
                    </label>
                    <div className="flex items-center gap-3">
                        <label className={small}>
                            {busy === "upload" ? "Uploading..." : post.imageUrl ? "Change photo" : "Upload photo"}
                            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={Boolean(busy)}
                                onChange={(e) => { upload(e.target.files[0]); e.target.value = ""; }} />
                        </label>
                        {post.imageUrl && <button type="button" className="text-xs font-bold text-red-500" onClick={() => set({ imageUrl: "" })}>Remove photo</button>}
                    </div>
                    {post.category === "PRESS" && (
                        <label className="block text-xs font-bold text-slate-600">
                            Article link (optional)
                            <input type="url" placeholder="https://" className={input} value={post.linkUrl} onChange={(e) => set({ linkUrl: e.target.value })} />
                        </label>
                    )}
                    <div className="flex gap-2">
                        <button type="submit" disabled={Boolean(busy)} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold disabled:bg-slate-200 cursor-pointer">
                            {post._id ? "Update post" : "Publish on website"}
                        </button>
                        {(post._id || post.title) && <button type="button" className={small} onClick={() => setPost({ ...EMPTY, category: post.category })}>Clear</button>}
                    </div>
                </form>

                <div>
                    <p className="text-xs font-bold text-slate-400 uppercase mb-2">Preview on website</p>
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                        {post.imageUrl && <img src={post.imageUrl} alt="" className="w-full h-40 object-cover" />}
                        <div className="p-4 space-y-1">
                            <p className="text-[11px] font-bold uppercase text-blue-600">{section.name}</p>
                            <h3 className="text-base font-bold text-slate-900 break-words">{post.title || "Your headline"}</h3>
                            <p className="text-sm text-slate-600 whitespace-pre-line break-words">{post.body}</p>
                            {post.category === "PRESS" && post.linkUrl && <p className="text-sm font-bold text-blue-600">Read more →</p>}
                        </div>
                    </div>
                </div>
            </div>

            <h2 className="text-sm font-bold text-slate-900">All posts</h2>
            {posts?.length === 0 && <p className="text-sm text-slate-500">Nothing published yet.</p>}
            {(posts || []).map((p) => (
                <div key={p._id} className="bg-white rounded-2xl border border-slate-200 p-3 flex items-center gap-3">
                    {p.imageUrl && <img src={p.imageUrl} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" />}
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-slate-800 truncate">{p.title}</p>
                        <p className="text-xs text-slate-500">
                            {SECTIONS.find((s) => s.id === p.category)?.name} · {new Date(p.createdAt).toLocaleDateString("en-IN")} · {p.isActive ? "Live" : "Hidden"}
                        </p>
                    </div>
                    <button type="button" className={small} disabled={Boolean(busy)}
                        onClick={() => run(() => api.saveLandingPost({ _id: p._id, isActive: !p.isActive }), p.isActive ? "Hidden from website" : "Live on website")}>
                        {p.isActive ? "Hide" : "Show"}
                    </button>
                    <button type="button" className={small} onClick={() => { setPost({ ...EMPTY, ...p }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>
                    <button type="button" className={small}
                        onClick={() => window.confirm("Delete this permanently?") && run(() => api.deleteLandingPost(p._id), "Deleted")}>
                        Delete
                    </button>
                </div>
            ))}
        </div>
    );
}
