export default function HumanTrackLogo({ size = 40 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="htLogoGrad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00E5FF" />
          <stop offset="55%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#FF2A5F" />
        </linearGradient>
      </defs>
      <path
        d="M32 4L56 18V46L32 60L8 46V18L32 4Z"
        stroke="url(#htLogoGrad)"
        strokeWidth="3"
        fill="rgba(12,14,28,0.9)"
      />
      <circle
        cx="32"
        cy="32"
        r="15"
        stroke="#00E5FF"
        strokeWidth="2"
        strokeDasharray="6 4"
        opacity="0.85"
      />
      <path
        d="M32 11V21M32 43V53M11 32H21M43 32H53"
        stroke="#00E5FF"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="32" cy="32" r="5" fill="#FF2A5F" />
    </svg>
  );
}
