import { useEffect, useRef } from "react";

interface AmbientTubesCanvasProps {
  enabled: boolean;
}

/**
 * Local-only cursor-reactive flowing ribbons inspired by the Tubes reference.
 * Uses rose/blush/silver tones on cool paper with zero external CDN requests
 * and respects prefers-reduced-motion.
 */
export function AmbientTubesCanvas({ enabled }: AmbientTubesCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!enabled) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = 0;
    let height = 0;
    const target = { x: 0.5, y: 0.4 };
    const strands = [
      { color: "rgba(225, 29, 72, 0.14)", width: 22, lag: 0.08, points: Array.from({ length: 18 }, () => ({ x: 0, y: 0 })) },
      { color: "rgba(251, 207, 216, 0.28)", width: 32, lag: 0.05, points: Array.from({ length: 18 }, () => ({ x: 0, y: 0 })) },
      { color: "rgba(203, 213, 225, 0.22)", width: 18, lag: 0.11, points: Array.from({ length: 18 }, () => ({ x: 0, y: 0 })) },
    ];

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const s of strands) {
        for (const p of s.points) {
          p.x = width * 0.5;
          p.y = height * 0.4;
        }
      }
    };

    resize();
    window.addEventListener("resize", resize);

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      target.x = (e.clientX - rect.left) / Math.max(1, rect.width);
      target.y = (e.clientY - rect.top) / Math.max(1, rect.height);
    };
    window.addEventListener("mousemove", onMove, { passive: true });

    let t = 0;
    const draw = () => {
      t += 0.014;
      ctx.clearRect(0, 0, width, height);
      const tx = target.x * width + Math.cos(t * 1.1) * 45;
      const ty = target.y * height + Math.sin(t * 0.9) * 32;

      for (let si = 0; si < strands.length; si++) {
        const s = strands[si];
        const head = s.points[0];
        head.x += (tx + Math.sin(t + si * 2) * 36 - head.x) * s.lag;
        head.y += (ty + Math.cos(t * 1.3 + si * 2) * 28 - head.y) * s.lag;
        for (let i = 1; i < s.points.length; i++) {
          const prev = s.points[i - 1];
          const curr = s.points[i];
          curr.x += (prev.x - curr.x) * 0.24;
          curr.y += (prev.y - curr.y) * 0.24;
        }
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length - 1; i++) {
          const xc = (s.points[i].x + s.points[i + 1].x) * 0.5;
          const yc = (s.points[i].y + s.points[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(s.points[i].x, s.points[i].y, xc, yc);
        }
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full opacity-90 blur-[18px]"
    />
  );
}
