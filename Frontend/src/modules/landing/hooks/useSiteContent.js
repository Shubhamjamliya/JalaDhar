import { useEffect, useState } from "react";
import { getSiteContent, countSiteVisit } from "../../../services/extrasApi";

const COUNTED_KEY = "jaladhaara-visit-counted";

/** Loads news, approved reviews and the visitor count, counting each browser once. */
export default function useSiteContent() {
  const [content, setContent] = useState({ posts: [], reviews: [], visitors: 0 });

  useEffect(() => {
    const load = async () => {
      if (!localStorage.getItem(COUNTED_KEY)) {
        localStorage.setItem(COUNTED_KEY, "1");
        await countSiteVisit().catch(() => localStorage.removeItem(COUNTED_KEY));
      }
      const res = await getSiteContent();
      setContent(res.data);
    };
    // The page works without this extra content
    load().catch(() => {});
  }, []);

  return content;
}
