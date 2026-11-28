/*
 * From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/spicy-wolverine-85
 * MIT License, Copyright (c) Nawsome
 */
import React from 'react';

interface MobileLoaderProps {
  className?: string;
}

export const MobileLoader: React.FC<MobileLoaderProps> = ({ className = '' }) => {
  return (
    <div
      className={`inline-flex items-center justify-center rounded-2xl bg-white/95 px-6 py-4 shadow-lg border border-slate-200/80 ${className}`}
      role="status"
      aria-label="Loading"
    >
      <div className="twd-uiverse-loader" aria-hidden="true">
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__bar" />
        <div className="twd-uiverse-loader__ball" />
      </div>
    </div>
  );
};

export default MobileLoader;
