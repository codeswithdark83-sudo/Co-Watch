import React from 'react';

export default function FloatingReactions({ reactions }) {
  if (!reactions || reactions.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden z-20"
      aria-hidden="true"
    >
      {reactions.map((rx) => (
        <div
          key={rx.id}
          style={{ left: `${rx.xOffset}%`, bottom: '68px' }}
          className="absolute flex flex-col items-center animate-reaction-float select-none"
        >
          <span className="text-3xl drop-shadow-md">{rx.emoji}</span>
          <span className="mt-0.5 rounded bg-[#FAF7FF]/90 border border-[#D9C5FF] px-1.5 py-0.5 text-[11px] font-medium text-[#1A1033]">
            {rx.username}
          </span>
        </div>
      ))}
    </div>
  );
}
