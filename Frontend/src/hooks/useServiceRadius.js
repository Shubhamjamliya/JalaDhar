import { useEffect, useState } from "react";
import { getPublicSettings } from "../services/settingsApi";

export const FALLBACK_RADIUS_KM = 200;
const RADIUS_STEPS_KM = [100, 150, 200, 250, 300, 350, 400, 450, 500];

/** Admin's default expert service radius. Experts can only choose this or more. */
export function useDefaultServiceRadius() {
    const [defaultKm, setDefaultKm] = useState(FALLBACK_RADIUS_KM);

    useEffect(() => {
        let active = true;
        getPublicSettings("pricing")
            .then((res) => {
                const setting = res?.data?.settings?.find((s) => s.key === "DEFAULT_SERVICE_RADIUS_KM");
                const km = Number(setting?.value);
                if (active && km > 0) setDefaultKm(Math.min(km, 500));
            })
            .catch(() => {});
        return () => { active = false; };
    }, []);

    return defaultKm;
}

/** The radius that applies: the expert's value if above the default */
export const toRadiusValue = (stored, defaultKm) => {
    const km = parseInt(stored, 10);
    return `${km > defaultKm ? Math.min(km, 500) : defaultKm} km`;
};

export const getRadiusOptions = (defaultKm) => [
    { value: `${defaultKm} km`, label: `${defaultKm} km (default)` },
    ...RADIUS_STEPS_KM.filter((km) => km > defaultKm).map((km) => ({ value: `${km} km`, label: `${km} km` }))
];

export const radiusHint = (defaultKm) =>
    `Requests come from within this road distance of your map location. Minimum ${defaultKm} km; you can only increase it.`;
