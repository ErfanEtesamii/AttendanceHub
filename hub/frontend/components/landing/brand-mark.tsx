// نشان AttendHub: ساعتِ درون مربعی گرد؛ عقربه‌ی بلند به نشانه‌ی تیک «ثبت شد» می‌شکند.
export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="AttendHub" className="lp-mark">
      <defs>
        <linearGradient id="lpm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8f84ff" /><stop offset="1" stopColor="#5a47e8" /></linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill="url(#lpm)" />
      <circle cx="24" cy="24" r="12.5" fill="none" stroke="#fff" strokeWidth="3" strokeOpacity=".92" />
      <path d="M17.6 24.4l4.5 4.6 8.4-9.6" fill="none" stroke="#ffb13d" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
