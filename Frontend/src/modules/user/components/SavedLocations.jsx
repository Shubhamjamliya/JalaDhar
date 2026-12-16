import { useEffect, useState } from "react";
import { getSavedAddresses } from "../../../services/userApi";

// Location step: saved addresses that have a map pin can be picked with one tap.
// When there is none and nothing is pinned yet, onNone fetches the current location.
export default function SavedLocations({ onPick, onNone, hasLocation }) {
    const [list, setList] = useState([]);

    useEffect(() => {
        let gone = false;
        getSavedAddresses()
            .then((res) => res.data.addresses.filter((a) => a.lat != null && a.lng != null))
            .catch(() => [])
            .then((pinned) => {
                if (gone) return;
                setList(pinned);
                if (!pinned.length && !hasLocation) onNone();
            });
        return () => { gone = true; };
        // Runs once when the step opens
    }, []);

    if (!list.length) return null;

    return (
        <div className="space-y-2">
            <p className="text-sm font-bold text-gray-700">Saved addresses</p>
            {list.map((a) => (
                <button key={a._id} type="button"
                    onClick={() => onPick({
                        lat: a.lat,
                        lng: a.lng,
                        formattedAddress: [a.village, a.mandal, a.district, a.state].filter(Boolean).join(", "),
                        addressComponents: { city: a.village, district: a.district, state: a.state },
                    })}
                    className="w-full text-left px-3 py-2 rounded-xl border border-blue-200 bg-blue-50">
                    <span className="block text-sm font-bold text-blue-700">{a.label}{a.isDefault ? " (Default)" : ""}</span>
                    <span className="block text-xs text-gray-600">{[a.village, a.district, a.state].join(", ")}</span>
                </button>
            ))}
        </div>
    );
}
