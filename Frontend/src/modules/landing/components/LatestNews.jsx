export const LABELS = { PRESS: "In the news", PHOTO: "Latest photograph", WELCOME: "Expert welcome" };

/** News the admin adds from time to time. Hidden until there is at least one post. */
export default function LatestNews({ posts }) {
  if (!posts?.length) return null;

  return (
    <section id="latest-news" className="scroll-mt-20 py-10 sm:py-14 px-4 sm:px-6 lg:px-8 w-full">
      <div className="max-w-6xl mx-auto">
        <h2 className="text-center text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[var(--color-text-primary)] mb-6 sm:mb-8">
          Latest News
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {posts.map((post) => (
            <article key={post._id} className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col">
              {post.imageUrl && <img src={post.imageUrl} alt={post.title} loading="lazy" className="w-full h-44 object-cover" />}
              <div className="p-5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-primary)]">{LABELS[post.category]}</p>
                <h3 className="text-base font-bold text-slate-900">{post.title}</h3>
                {post.body && <p className="text-sm text-slate-600 whitespace-pre-line">{post.body}</p>}
                {post.linkUrl && (
                  <a href={post.linkUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-bold text-[var(--color-primary)]">
                    Read more →
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
