/** Typographic brand mark: tooth glyph in the clinical-teal tile. */
export function LogoMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="white" role="img">
        <path
          d="M12 3.1c-1.1-1.4-2.8-2-4.3-1.2C5.8 2.8 4.7 5 5.2 7.2c.4 1.7 1.1 2.6 1.4 4 .3 1.4.2 3.3.6 4.9.2 1.3.5 2.8 1.6 2.8 1.2 0 1-1.8 1.7-2.9.3-.5.8-.8 1.5-.8s1.2.3 1.5.8c.7 1.1.5 2.9 1.7 2.9 1.1 0 1.4-1.5 1.6-2.8.4-1.6.3-3.5.6-4.9.3-1.4 1-2.3 1.4-4 .5-2.2-.6-4.4-2.5-5.3-1.5-.8-3.2-.2-4.3 1.2Z"
        />
      </svg>
    </span>
  );
}

export function BrandWordmark() {
  return (
    <span className="brand">
      <LogoMark />
      <span className="brand-text">
        <span className="brand-name">
          Dental ID <span className="brand-ai">AI</span>
        </span>
        <span className="brand-tagline">Forensic support</span>
      </span>
    </span>
  );
}
