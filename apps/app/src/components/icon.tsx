import { Picture } from "@/components/picture";

/** Our own line icons, on a 24 by 24 grid. */
const PATHS = {
  today:
    '<circle cx="12" cy="10" r="4"/><path d="M12 2v1.5M4.5 10H3M21 10h-1.5M6.500 4.500l1 1M17.500 4.500l-1 1M3 17c2 0 2 1.500 4.500 1.500S10 17 12 17s2.500 1.500 4.500 1.500S19 17 21 17"/>',
  places:
    '<path d="M12 21s-7-6-7-11.500a7 7 0 0 1 14 0C19 15 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
  boats:
    '<path d="M3 14h18c-.5 3-2 5-4 6H6.500C4.500 19 3.500 17 3 14zM6 14V9h9l3 5M8 9V5h5v4"/>',
  mototaxi:
    '<circle cx="5.500" cy="16.500" r="3"/><circle cx="18.500" cy="16.500" r="3"/><path d="M8.500 16.500h5l3-6.500M5.500 16.500l3-5h6.500M14 7h3l1.500 6.500"/>',
  back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
} as const;
export type IconName = keyof typeof PATHS;

/** An icon in one color of the theme. The text beside it says what it means. */
export function Icon({
  name,
  color,
  size = 24,
}: {
  name: IconName;
  color: string;
  size?: number;
}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;
  return (
    <Picture
      source={{ uri: `data:image/svg+xml;base64,${btoa(svg)}` }}
      style={{ width: size, height: size }}
      alt=""
      eager
    />
  );
}
