import './logo.css';

export default function Logo({ variant = 'mark', tone = 'auto', entrance = false }: {
  variant?: 'mark' | 'full';
  tone?: 'auto' | 'light' | 'dark';
  entrance?: boolean;
}) {
  return <span className={`drishti-logo drishti-logo--${variant}${entrance ? ' drishti-logo--entrance' : ''}`}
    data-logo-tone={tone} role="img" aria-label="Drishti Digital Forensics">
    <span className="drishti-logo-ink" aria-hidden="true" />
    <span className="drishti-logo-accent" aria-hidden="true" />
  </span>;
}
