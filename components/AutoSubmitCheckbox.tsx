'use client';

// A filter checkbox that applies itself: ticking it submits its form straight away (no need to press Apply).
export default function AutoSubmitCheckbox({ name, defaultChecked, children }: { name: string; defaultChecked: boolean; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" name={name} value="1" defaultChecked={defaultChecked} onChange={(event) => event.currentTarget.form?.requestSubmit()} />
      {children}
    </label>
  );
}
