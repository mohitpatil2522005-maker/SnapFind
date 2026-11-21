import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DesktopSettingsAvailability } from './App';

describe('desktop settings availability', () => {
  it('removes parallel OCR controls and disables unavailable model preferences', () => {
    render(<DesktopSettingsAvailability />);

    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.getByText(/Parallel OCR: unavailable/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Visual search/)).toBeDisabled();
    expect(screen.getByLabelText(/Meaning search/)).toBeDisabled();
  });
});
