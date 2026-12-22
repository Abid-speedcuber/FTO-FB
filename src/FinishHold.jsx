import React from "react";

export default function FinishHold({ marker }) {
  if (!marker) return null;
  return <span className="finish-hold">
    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h13m-5-5 5 5-5 5" /></svg>
    <span>{marker}</span>
  </span>;
}
