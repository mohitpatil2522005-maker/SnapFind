import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SliderField } from './SliderField';

describe('SliderField', () => {
  it('renders the formatted readout and reports numeric changes', () => {
    const onChange = vi.fn();
    render(
      <SliderField
        label="Threshold"
        value={80}
        min={0}
        max={100}
        testId="threshold"
        formatValue={(value) => `${value}%`}
        onChange={onChange}
      />,
    );

    expect(screen.getByText('80%')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('threshold'), { target: { value: '65' } });
    expect(onChange).toHaveBeenCalledWith(65);
  });

  it('renders an inline action next to the slider', () => {
    render(
      <SliderField
        label="Threshold"
        value={1}
        min={0}
        max={2}
        onChange={() => {}}
        action={
          <button type="button" onClick={() => {}}>
            Re-group
          </button>
        }
      />,
    );

    expect(screen.getByRole('button', { name: 'Re-group' })).toBeInTheDocument();
  });
});
