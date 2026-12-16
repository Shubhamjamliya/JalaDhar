import { useRef, useState } from "react";

const WIDTH = 500;
const HEIGHT = 150;

// Draw with a finger or mouse. Reports a PNG data URL, or "" when cleared.
export default function SignaturePad({ onChange }) {
    const canvas = useRef(null);
    const drawing = useRef(false);
    const moved = useRef(false);
    const [signed, setSigned] = useState(false);

    const point = (e) => {
        const box = canvas.current.getBoundingClientRect();
        return [(e.clientX - box.left) * (WIDTH / box.width), (e.clientY - box.top) * (HEIGHT / box.height)];
    };

    const start = (e) => {
        canvas.current.setPointerCapture(e.pointerId);
        const ctx = canvas.current.getContext("2d");
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.strokeStyle = "#0f172a";
        ctx.beginPath();
        ctx.moveTo(...point(e));
        drawing.current = true;
    };

    const move = (e) => {
        if (!drawing.current) return;
        const ctx = canvas.current.getContext("2d");
        ctx.lineTo(...point(e));
        ctx.stroke();
        moved.current = true;
    };

    const end = () => {
        if (!drawing.current) return;
        drawing.current = false;
        // A single tap is not a signature
        if (moved.current) {
            setSigned(true);
            onChange(canvas.current.toDataURL("image/png"));
        }
    };

    const clear = () => {
        canvas.current.getContext("2d").clearRect(0, 0, WIDTH, HEIGHT);
        moved.current = false;
        setSigned(false);
        onChange("");
    };

    return (
        <div>
            <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-slate-700">Your signature *</span>
                {signed && <button type="button" onClick={clear} className="text-xs font-bold text-red-500 cursor-pointer">Clear</button>}
            </div>
            <div className="relative">
                <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-label="Signature box"
                    onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                    className="w-full h-24 rounded-xl border-2 border-dashed border-slate-300 bg-white touch-none cursor-crosshair" />
                {!signed && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">Sign here with your finger or mouse</span>}
            </div>
        </div>
    );
}
