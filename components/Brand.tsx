/* eslint-disable @next/next/no-img-element */

type Props = {
  className?: string;
  alt?: string;
};

/** Nabis brand mark (transparent PNG, switches color for dark mode). */
export function BrandMark({ className = "", alt = "" }: Props) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <img src="/brand/nabis-mark.png" alt={alt} className="h-full w-full object-contain dark:hidden" />
      <img src="/brand/nabis-mark-light.png" alt={alt} className="hidden h-full w-full object-contain dark:block" />
    </span>
  );
}

/** Full stacked Nabis logo lockup. */
export function BrandLockup({ className = "", alt = "nabis" }: Props) {
  return (
    <span className={`relative inline-flex ${className}`}>
      <img src="/brand/nabis-lockup.png" alt={alt} className="h-full w-auto object-contain dark:hidden" />
      <img src="/brand/nabis-lockup-light.png" alt={alt} className="hidden h-full w-auto object-contain dark:block" />
    </span>
  );
}
