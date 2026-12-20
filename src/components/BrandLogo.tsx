import { useEffect, useState } from 'react';

interface Props {
  src: string | null;
  alt: string;
  fallbackText: string;
  accent?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  pipCount?: number;
}

const DIMENSIONS = {
  xs: { box: 18, img: 12, radius: 6, font: '0.54rem' },
  sm: { box: 26, img: 16, radius: 8, font: '0.6rem' },
  md: { box: 42, img: 24, radius: 14, font: '0.76rem' },
  lg: { box: 46, img: 27, radius: 15, font: '0.84rem' },
};

export function BrandLogo({ src, alt, fallbackText, accent = '#3b82f6', size = 'md', pipCount = 0 }: Props) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const dim = DIMENSIONS[size];
  const showFallback = !src || failed;

  return (
    <div
      className={showFallback ? 'service-avatar' : 'logo-medallion'}
      style={{
        width: dim.box,
        height: dim.box,
        borderRadius: dim.radius,
        fontSize: dim.font,
        background: showFallback
          ? `linear-gradient(135deg, ${accent}, ${accent}cc)`
          : undefined,
      }}
    >
      {showFallback ? (
        <span>{fallbackText.slice(0, 3).toUpperCase()}</span>
      ) : (
        <img
          src={src}
          alt={alt}
          width={dim.img}
          height={dim.img}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          style={{
            width: dim.img,
            height: dim.img,
            objectFit: 'contain',
            display: 'block',
          }}
        />
      )}
      {pipCount > 0 && <span className="avatar-pip">{pipCount}</span>}
    </div>
  );
}
