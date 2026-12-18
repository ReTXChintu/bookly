// The desert night behind a hero: stars that twinkle, a faint crescent moon and a dune line.
const STARS: [number, number, number, string, number, number][] = [
  [60, 40, 1.4, "#F4EFE6", 3.4, -0.4],
  [140, 120, 1, "#F4EFE6", 4.1, -1.4],
  [250, 64, 0.9, "#F4EFE6", 3.8, -2.4],
  [420, 30, 1.2, "#F4EFE6", 3.1, -2],
  [520, 90, 0.9, "#A99BFF", 4.6, -0.9],
  [610, 24, 1.5, "#F4EFE6", 3.7, -2.6],
  [700, 140, 1, "#F4EFE6", 5, -0.2],
  [780, 60, 1.3, "#F5B544", 3.3, -1.7],
  [850, 180, 0.9, "#F4EFE6", 4.4, -3],
  [930, 36, 1.2, "#F4EFE6", 3.9, -1.1],
  [960, 250, 1, "#A99BFF", 4.2, -2.2],
  [560, 300, 0.8, "#F4EFE6", 3.6, -0.6],
  [880, 330, 1.1, "#F4EFE6", 4.8, -1.9],
  [340, 210, 0.8, "#A99BFF", 4.3, -3.1],
];

export function StarField() {
  return (
    <svg aria-hidden="true" viewBox="0 0 1000 400" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 h-full w-full">
      {STARS.map(([cx, cy, r, fill, duration, delay], i) => (
        <circle key={i} cx={cx} cy={cy} r={r} fill={fill} style={{ animation: `twinkle ${duration}s ease-in-out infinite`, animationDelay: `${delay}s` }} />
      ))}
      <path d="M905 92a26 26 0 1 0 30 34 20 20 0 0 1-30-34z" fill="#F5B544" opacity="0.18" />
      <path d="M0 400 C 180 330 330 350 500 372 C 680 395 820 320 1000 350 L1000 400 Z" fill="#121422" opacity="0.7" />
    </svg>
  );
}
