import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ReactCrop from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";

const MAX_SIDE = 3000;

/** Draw the selected area of the displayed image at its original resolution */
const cropToFile = (img, crop, file) =>
    new Promise((resolve) => {
        const scaleX = img.naturalWidth / img.width;
        const scaleY = img.naturalHeight / img.height;
        const sw = crop.width * scaleX;
        const sh = crop.height * scaleY;
        const shrink = Math.min(1, MAX_SIDE / Math.max(sw, sh));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(sw * shrink);
        canvas.height = Math.round(sh * shrink);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, crop.x * scaleX, crop.y * scaleY, sw, sh, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
            (blob) => resolve(
                blob
                    ? new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.jpg`, { type: "image/jpeg" })
                    : file
            ),
            "image/jpeg",
            0.92
        );
    });

/** Lets the user crop one image. onDone receives the file to upload, or null if cancelled. */
export default function ImageCropModal({ file, onDone }) {
    const imgRef = useRef(null);
    const [crop, setCrop] = useState();

    useEffect(() => {
        const url = URL.createObjectURL(file);
        imgRef.current.src = url;
        return () => URL.revokeObjectURL(url);
    }, [file]);

    const handleConfirm = async () => {
        // No selection means the whole picture is kept
        if (!crop?.width || !crop?.height) return onDone(file);
        onDone(await cropToFile(imgRef.current, crop, file));
    };

    return createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 p-4">
            <div role="dialog" aria-modal="true" aria-label="Crop picture" className="w-full max-w-lg rounded-2xl bg-white p-4 space-y-3">
                <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Crop Picture</h3>
                    <p className="text-[11px] text-slate-500">Drag over the picture to select the area to keep.</p>
                </div>
                <div className="flex justify-center rounded-xl bg-slate-100">
                    <ReactCrop crop={crop} onChange={(c) => setCrop(c)} keepSelection>
                        <img
                            ref={imgRef}
                            alt="Selected for upload"
                            style={{ maxHeight: "60vh" }}
                            // Formats the browser cannot display are uploaded as they are
                            onError={() => onDone(file)}
                        />
                    </ReactCrop>
                </div>
                <div className="flex justify-end gap-2">
                    <button
                        type="button"
                        onClick={() => onDone(null)}
                        className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleConfirm}
                        className="px-5 py-2.5 rounded-xl bg-[#0A84FF] text-white text-xs font-extrabold cursor-pointer"
                    >
                        {crop?.width && crop?.height ? "Crop & Upload" : "Upload Full Picture"}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
}
