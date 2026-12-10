/** Draft notice text (version draft-2026-12-09). Needs legal review before any real use. */
export function DemoNotice() {
  return (
    <div className="notice" role="note">
      <p>
        <strong>Demo notice (draft).</strong> This is a development demo that uses made-up data. It
        is for organising household meals, not for managing allergies or medical diets.
      </p>
      <ul>
        <li>It cannot tell whether a food is safe for someone with an allergy.</li>
        <li>Always check food labels, ingredients and how food is prepared.</li>
        <li>
          If anyone has a known or suspected food allergy, or a medically advised diet, automatic
          meal planning stays off for the household.
        </li>
      </ul>
    </div>
  );
}
