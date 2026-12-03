import { flipSquare, mirrorSquare, squareName, type Field } from "../../shared/field";

// Squares are drawn left to right, top to bottom. Names are always the stored,
// unflipped ones; when flipped, the top-left button is flipSquare("A1"). Mirrored (the camera shows the field as in a
// mirror) swaps left and right as well, so the top-left button is mirrorSquare("A1").
export function Grid({ field, flipped, mirrored = false, selected, onPick, disabled }: {
  field: Field;
  flipped: boolean;
  mirrored?: boolean;
  selected: string | string[] | null;
  onPick(square: string): void;
  disabled?: boolean;
}) {
  const squares: string[] = [];
  for (let row = 0; row < field.rows; row++) {
    for (let col = 0; col < field.cols; col++) {
      const square = mirrored ? mirrorSquare(squareName(col, row), field) : squareName(col, row);
      squares.push(flipped ? flipSquare(square, field) : square);
    }
  }
  return (
    <div className="grid" style={{ gridTemplate: `repeat(${field.rows}, 1fr) / repeat(${field.cols}, 1fr)` }}>
      {squares.map((square) => (
        <button
          key={square}
          type="button"
          aria-label={square}
          aria-pressed={[selected].flat().includes(square)}
          disabled={disabled}
          onClick={() => onPick(square)}
        />
      ))}
    </div>
  );
}
