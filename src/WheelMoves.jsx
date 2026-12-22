import React, { useEffect, useRef } from "react";

export default function WheelMoves({ as: Tag = "span", position, length, onSeek, children, ...props }) {
  const host = useRef(), latest = useRef(), pending = useRef(null);
  latest.current = { position, length, onSeek };
  useEffect(() => {
    let accumulated = 0;
    const wheel = (event) => {
      if (event.ctrlKey || event.metaKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault(); event.stopPropagation();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1);
      if (Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
      accumulated += delta;
      if (Math.abs(accumulated) < 40) return;
      const direction = Math.sign(accumulated); accumulated = 0;
      const now = performance.now(), state = latest.current,
        previous = pending.current && now - pending.current.time < 600 ? pending.current.step : state.position,
        step = Math.max(0, Math.min(state.length, previous + direction));
      pending.current = { time: now, step };
      state.onSeek(step);
    };
    const element = host.current;
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  return <Tag {...props} ref={host} onPointerDown={() => { pending.current = null; }} onMouseLeave={() => { pending.current = null; }}>{children}</Tag>;
}
