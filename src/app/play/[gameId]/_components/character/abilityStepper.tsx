import type {ReactNode} from "react";

type AbilityStepperProps = {
    label: string;       // the ability's name, for the buttons' labels ("Lower Strength")
    value: number;       // NaN while the field is blank
    min: number;
    max: number;
    blank?: number;      // what a blank field counts as (default: min)
    onChange: (value: number) => void;
    children: ReactNode; // the field between the buttons: a number input or a select
};

// − and + either side of an ability score's field in the creator and the edit form (fableUpdates2 task 80), always
// shown: the browser draws its own number arrows only on hover, and phones none. Each press moves the value by 1 within
// min-max; a value outside the limits goes to the nearest limit first. A button at its limit is disabled.
export default function AbilityStepper({label, value, min, max, blank = min, onChange, children}: AbilityStepperProps) {
    const current = Number.isFinite(value) ? Math.trunc(value) : blank;
    const step = (by: -1 | 1) => onChange(Math.min(max, Math.max(min, current + by)));
    return (
        <div className="ability-box__stepper">
            <button type="button" className="btn btn-ghost btn-xs btn-square ability-box__step" aria-label={`Lower ${label}`}
                    disabled={current <= min} onClick={() => step(-1)}>−</button>
            {children}
            <button type="button" className="btn btn-ghost btn-xs btn-square ability-box__step" aria-label={`Raise ${label}`}
                    disabled={current >= max} onClick={() => step(1)}>+</button>
        </div>
    );
}
