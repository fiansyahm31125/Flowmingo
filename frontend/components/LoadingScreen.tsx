import { FlamingoLogo } from './FlamingoLogo';

/** Branded splash; styles live in index.html so the pre-JS shell matches. */
export function LoadingScreen({ message = 'Memuat workspace…' }: { message?: string }) {
  return (
    <div className="fm-splash" role="status" aria-live="polite">
      <div className="fm-splash-mark">
        <FlamingoLogo />
      </div>
      <div className="fm-splash-name">Flowmingo</div>
      <div className="fm-splash-track" aria-hidden="true">
        <div className="fm-splash-bar" />
      </div>
      <p className="fm-splash-text">{message}</p>
    </div>
  );
}
