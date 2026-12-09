export function FlamingoLogo({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Head, downward flamingo beak, slender S-neck, and sleek wing body */}
      <path
        d="M17.2 3.4C20.2 3.4 22.8 5.1 23.6 7.8C23.9 8.9 23.7 10.2 22.7 10.9C22.2 11.3 21.6 10.9 21.6 10.2C21.6 9.3 21.4 8.5 20.6 7.9C19.8 7.3 18.7 7.1 17.6 7.4C15.9 7.8 14.5 9.1 14.4 10.8C14.3 12.6 15.8 13.8 18.1 14.6C21.4 15.7 24.4 17.3 24.1 20.2C23.8 22.8 21.2 24.1 17.8 24.1C14.5 24.1 11.9 22.2 11.6 19.3C11.4 17.3 12.3 15.7 12.4 14.1C12.5 12.6 11.6 11.1 11.6 9.2C11.6 5.9 14.1 3.4 17.2 3.4Z"
        fill="currentColor"
      />
      {/* Tail feather accent */}
      <path
        d="M12.2 18.8L8.4 17.4C9.1 19.6 10.6 21.2 12.8 21.8Z"
        fill="currentColor"
      />
      {/* Standing leg */}
      <path
        d="M16.1 23.4V29.1M13.9 29.1H18.3"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Characteristic bent flamingo leg */}
      <path
        d="M18.6 23.3L21.5 25.7L18.1 27.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
