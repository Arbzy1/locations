import { useTheme } from '../../lib/theme';

type Shot = { desktop: string; phone: string };

/** A picture of the app in the visitor's theme. Phones get a closer crop, so it stays readable. */
export default function Screenshot({
  dark,
  light,
  alt,
  eager = false,
}: {
  dark: Shot;
  light: Shot;
  alt: string;
  eager?: boolean;
}) {
  const { theme } = useTheme();
  const shot = theme === 'light' ? light : dark;
  return (
    <picture>
      <source media="(max-width: 639px)" srcSet={shot.phone} width={800} height={600} />
      <img
        src={shot.desktop}
        alt={alt}
        width={1280}
        height={799}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'auto'}
        decoding="async"
        className="h-auto w-full rounded-xl border border-border shadow-lg"
      />
    </picture>
  );
}
