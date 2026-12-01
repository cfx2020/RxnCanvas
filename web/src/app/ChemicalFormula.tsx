export function ChemicalFormula({ formula }: { formula: string }) {
  return <span>{formula.split(/(\d+)/).map((part, index) => index % 2
    ? <sub key={index}>{part}</sub>
    : part)}</span>
}
