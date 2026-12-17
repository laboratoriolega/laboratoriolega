"use client";

interface NavidadGarlandBorderProps {
  isCollapsed?: boolean;
}

const BULB_PALETTE = [
  { fill: "#ef4444", glow: "0 0 8px 2px rgba(239, 68, 68, 0.7)" },
  { fill: "#facc15", glow: "0 0 8px 2px rgba(250, 204, 21, 0.75)" },
  { fill: "#22c55e", glow: "0 0 8px 2px rgba(34, 197, 94, 0.7)" },
  { fill: "#38bdf8", glow: "0 0 8px 2px rgba(56, 189, 248, 0.7)" },
] as const;

const HORIZONTAL_GARLAND_BG =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='14' viewBox='0 0 48 14'%3E%3Cpath d='M0,6 Q12,13 24,6 Q36,13 48,6' fill='none' stroke='%2314532d' stroke-width='4.5' stroke-linecap='round'/%3E%3Cpath d='M0,6 Q12,12 24,6 Q36,12 48,6' fill='none' stroke='%2316a34a' stroke-width='2' stroke-dasharray='3 4' stroke-linecap='round'/%3E%3Cpath d='M0,5 Q12,10 24,5 Q36,10 48,5' fill='none' stroke='%23b45309' stroke-width='0.9' opacity='0.65'/%3E%3C/svg%3E")`;

const VERTICAL_GARLAND_BG =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='48' viewBox='0 0 14 48'%3E%3Cpath d='M7,0 Q1,12 7,24 Q1,36 7,48' fill='none' stroke='%2314532d' stroke-width='4.5' stroke-linecap='round'/%3E%3Cpath d='M7,0 Q1,12 7,24 Q1,36 7,48' fill='none' stroke='%2316a34a' stroke-width='2' stroke-dasharray='3 4' stroke-linecap='round'/%3E%3Cpath d='M8,0 Q3,12 8,24 Q3,36 8,48' fill='none' stroke='%23b45309' stroke-width='0.9' opacity='0.65'/%3E%3C/svg%3E")`;

function FairyBulb({ index, vertical = false }: { index: number; vertical?: boolean }) {
  const color = BULB_PALETTE[index % BULB_PALETTE.length];
  const animClass = index % 2 === 0 ? "navidad-bulb-a" : "navidad-bulb-b";
  return (
    <span
      className={animClass}
      style={{
        display: "inline-flex",
        flexDirection: vertical ? "row-reverse" : "column",
        alignItems: "center",
        animationDelay: `${(index % 4) * 0.45}s`,
      }}
    >
      <span
        style={{
          width: vertical ? "3px" : "4px",
          height: vertical ? "4px" : "3px",
          background: "#14532d",
          borderRadius: "1px",
          display: "block",
        }}
      />
      <span
        style={{
          width: vertical ? "8px" : "6px",
          height: vertical ? "6px" : "8px",
          borderRadius: "999px",
          background: color.fill,
          boxShadow: color.glow,
          display: "block",
        }}
      />
    </span>
  );
}

function CornerHolly() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 12 C7 8 4 12 6 16 C9 15 11 14 12 12 Z" fill="#15803d" />
      <path d="M12 12 C17 8 20 12 18 16 C15 15 13 14 12 12 Z" fill="#166534" />
      <circle cx="12" cy="11" r="2.4" fill="#dc2626" />
      <circle cx="14.5" cy="13.2" r="2" fill="#ef4444" />
      <circle cx="9.8" cy="13.2" r="1.9" fill="#b91c1c" />
    </svg>
  );
}

/**
 * Renders festive pine garlands and twinkling LED fairy lights along the sidebar card borders.
 */
export default function NavidadGarlandBorder({ isCollapsed = false }: NavidadGarlandBorderProps) {
  const topBulbsCount = isCollapsed ? 3 : 9;
  const sideBulbsCount = 15;
  const bottomBulbsCount = isCollapsed ? 3 : 8;

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 40,
        borderRadius: "16px",
      }}
    >
      {/* Top edge garland + lights */}
      <div
        style={{
          position: "absolute",
          top: "-6px",
          left: "10px",
          right: "10px",
          height: "14px",
          backgroundImage: HORIZONTAL_GARLAND_BG,
          backgroundRepeat: "repeat-x",
          backgroundSize: "48px 14px",
          display: "flex",
          justifyContent: "space-around",
          alignItems: "flex-start",
          paddingTop: "4px",
        }}
      >
        {Array.from({ length: topBulbsCount }).map((_, idx) => (
          <FairyBulb key={`t-${idx}`} index={idx} />
        ))}
      </div>

      {/* Right vertical edge garland + lights (borde lateral derecho del sidebar) */}
      <div
        style={{
          position: "absolute",
          top: "10px",
          right: "-7px",
          bottom: "10px",
          width: "14px",
          backgroundImage: VERTICAL_GARLAND_BG,
          backgroundRepeat: "repeat-y",
          backgroundSize: "14px 48px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          alignItems: "flex-end",
          padding: "8px 0",
        }}
      >
        {Array.from({ length: sideBulbsCount }).map((_, idx) => (
          <FairyBulb key={`r-${idx}`} index={idx} vertical />
        ))}
      </div>

      {/* Bottom edge garland + lights */}
      <div
        style={{
          position: "absolute",
          bottom: "-6px",
          left: "10px",
          right: "10px",
          height: "14px",
          backgroundImage: HORIZONTAL_GARLAND_BG,
          backgroundRepeat: "repeat-x",
          backgroundSize: "48px 14px",
          display: "flex",
          justifyContent: "space-around",
          alignItems: "flex-end",
          paddingBottom: "3px",
        }}
      >
        {Array.from({ length: bottomBulbsCount }).map((_, idx) => (
          <FairyBulb key={`b-${idx}`} index={idx + 1} />
        ))}
      </div>

      {/* Top-right & bottom-right holly berry corners */}
      <div style={{ position: "absolute", top: "-7px", right: "-7px" }}>
        <CornerHolly />
      </div>
      <div style={{ position: "absolute", bottom: "-7px", right: "-7px" }}>
        <CornerHolly />
      </div>
    </div>
  );
}
