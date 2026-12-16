import { useEffect, useState } from "react";
import { getSavedAddresses } from "../../../services/userApi";

const toFields = (a) => ({ village: a.village, mandal: a.mandal || "", district: a.district, state: a.state });
// A pin with no district/state does not contradict anything
const agrees = (pinned, saved) => !pinned || pinned.trim().toLowerCase() === saved.trim().toLowerCase();

// Fills the booking form's location fields from a saved address; hidden when none are saved.
// autoFill fills in the default address, unless the pinned land is in another district or state.
export default function SavedAddressPicker({ onPick, autoFill = false, pinned }) {
    const [list, setList] = useState([]);
    const [selected, setSelected] = useState("");

    useEffect(() => {
        getSavedAddresses().then((res) => {
            const { addresses } = res.data;
            setList(addresses);
            // The address picked on the location step wins over the default
            const picked = addresses.find((a) => a.lat != null && a.lat === pinned?.lat && a.lng === pinned?.lng);
            const def = addresses.find((a) => a.isDefault);
            const fill = picked || (def && agrees(pinned?.district, def.district) && agrees(pinned?.state, def.state) ? def : null);
            if (autoFill && fill) {
                setSelected(fill._id);
                onPick(toFields(fill));
            }
        }).catch(() => {});
        // Runs once when the form opens, so it never overwrites what the user types later
    }, []);

    if (!list.length) return null;

    return (
        <select
            value={selected}
            onChange={(e) => {
                const a = list.find((x) => x._id === e.target.value);
                setSelected(e.target.value);
                if (a) onPick(toFields(a));
            }}
            className="w-full px-3 py-2.5 rounded-xl border border-blue-200 bg-blue-50 text-sm font-semibold text-blue-700 outline-none"
        >
            <option value="">Use a saved address...</option>
            {list.map((a) => <option key={a._id} value={a._id}>{a.label}: {a.village}, {a.district}</option>)}
        </select>
    );
}
