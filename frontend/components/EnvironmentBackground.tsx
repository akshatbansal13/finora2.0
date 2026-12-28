/** The film's studio wall behind every page: a pool of warm light, with grain so the dark gradient shows no bands. */
export default function EnvironmentBackground() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-background">
      <div className="studio-light absolute inset-0" />
      <div className="premium-noise absolute inset-0 opacity-30 mix-blend-overlay" />
    </div>
  );
}
