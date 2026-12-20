export function DecimalNuberIcon({ top, bottom }) {
  return <span className="relative">
    <span>{top}</span>
    <span className="absolute -bottom-1.5 right-0 text-[9px] font-extrabold">{bottom}</span>
  </span>
}