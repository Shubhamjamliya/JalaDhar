// Shown until the admin saves their own text under Policies (setting key: walta_policy)
export const WALTA_TITLE = "Legal Disclaimer: WALTA Act & Groundwater Regulations";

export const WALTA_DEFAULT = `<p>Jaladhaara provides general information and awareness resources on groundwater conservation, borewell regulations and applicable legal provisions, including the Telangana Water, Land and Trees (WALTA) Act, 2002.</p><p>The information provided is intended for educational and reference purposes only and should not be construed as legal advice, statutory approval or authorization for borewell drilling or groundwater extraction.</p><p>All users and experts are advised to comply with the applicable laws, rules and guidelines of the relevant government authorities and obtain necessary permissions wherever required. Regulatory provisions may vary across states and are subject to change. Users should verify the latest requirements with the competent authorities before undertaking any regulated activity.</p>`;

export const resolvePolicyPdfUrl = (url) => {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/public/")) {
    const rawApiUrl = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
    const apiOrigin = String(rawApiUrl).trim().replace(/\/api\/?$/, "");
    return `${apiOrigin}${trimmed}`;
  }
  return trimmed;
};

export const extractWaltaPdf = (settings = []) => {
  if (!Array.isArray(settings)) return null;
  const item = settings.find((s) => s?.key === "walta_policy_pdf");
  if (!item || !item.value) return null;
  let raw = item.value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = { url: raw };
    }
  }
  if (!raw || typeof raw !== "object") return null;
  const url = resolvePolicyPdfUrl(raw.url);
  if (!url) return null;
  return {
    url,
    fileName: raw.fileName || "WALTA-Act.pdf",
    fileSize: typeof raw.fileSize === "number" ? raw.fileSize : null,
    uploadedAt: raw.uploadedAt || null,
  };
};

export const formatPdfFileSize = (bytes) => {
  if (!bytes || typeof bytes !== "number" || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};
