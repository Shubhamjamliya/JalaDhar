const SECTIONS = [
    ["basic", "basic details"],
    ["qualification", "qualification"],
    ["training", "equipment"],
    ["address", "service area"],
    ["kyc", "KYC & bank details"]
];

/** Short list of unfinished sections for reminder messages, e.g. "basic details, equipment". */
export const pendingSections = (completion) =>
    SECTIONS.filter(([key]) => completion?.steps && !completion.steps[key]).map(([, label]) => label).join(", ");
