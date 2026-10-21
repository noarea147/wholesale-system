/** "→" (or "←" with `back`), mirrored in right-to-left languages so it always points the reading way. */
export function Arrow({ back = false }: { back?: boolean }) {
  return (
    <span aria-hidden className="inline-block rtl:-scale-x-100">
      {back ? "←" : "→"}
    </span>
  );
}
