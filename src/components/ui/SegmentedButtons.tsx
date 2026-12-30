type SegmentedButtonsProps<Option extends string> = {
  label: string;
  options: readonly Option[];
  labels: Record<Option, string>;
  value: string;
  onChange: (option: Option) => void;
  disabled?: boolean;
};

/**
 * Single-choice buttons that stack on narrow screens.
 */
export function SegmentedButtons<Option extends string>({
  label,
  options,
  labels,
  value,
  onChange,
  disabled,
}: SegmentedButtonsProps<Option>) {
  return (
    <div className="flex w-fit max-sm:flex-col max-sm:w-full border border-[#000091]" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          type="button"
          key={option}
          disabled={disabled}
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className="px-4 min-h-10 text-[#000091] aria-pressed:bg-[#000091] aria-pressed:text-white disabled:opacity-50"
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
}
