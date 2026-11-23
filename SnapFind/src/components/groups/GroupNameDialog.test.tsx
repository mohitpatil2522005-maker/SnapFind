import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { GroupNameDialog } from './GroupNameDialog';

const labels = {
  title: 'What should this folder be called?',
  description: 'Stored on this PC and shown only inside SnapFind.',
  placeholder: 'Folder name',
  confirmLabel: 'Save name',
  cancelLabel: 'Cancel',
  emptyLabel: 'Enter a name first.',
};

function setup(overrides: Partial<React.ComponentProps<typeof GroupNameDialog>> = {}) {
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  render(
    <GroupNameDialog open {...labels} onSubmit={onSubmit} onCancel={onCancel} {...overrides} />,
  );
  return { onSubmit, onCancel };
}

describe('GroupNameDialog', () => {
  it('asks the user for a folder name', () => {
    setup();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(labels.title)).toBeInTheDocument();
    expect(screen.getByTestId('group-name-input')).toHaveFocus();
  });

  it('submits the trimmed name', () => {
    const { onSubmit } = setup();
    fireEvent.change(screen.getByTestId('group-name-input'), {
      target: { value: '  Passport photos  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: labels.confirmLabel }));
    expect(onSubmit).toHaveBeenCalledWith('Passport photos');
  });

  it('refuses an empty name', () => {
    const { onSubmit } = setup();
    fireEvent.click(screen.getByRole('button', { name: labels.confirmLabel }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(labels.emptyLabel);
  });

  it('pre-fills the current name when renaming', () => {
    setup({ initialValue: 'Family' });
    expect(screen.getByTestId('group-name-input')).toHaveValue('Family');
  });

  it('cancels on Escape', () => {
    const { onCancel } = setup();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
  });

  it('renders nothing while closed', () => {
    setup({ open: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
