import { describe, expect, it } from 'vitest';
import { parseMarks, stripMarks } from './highlight';

describe('parseMarks', () => {
  it('splits plain and marked segments', () => {
    const segments = parseMarks('the <mark>wifi</mark> password');
    expect(segments).toEqual([
      { text: 'the ', marked: false },
      { text: 'wifi', marked: true },
      { text: ' password', marked: false },
    ]);
  });

  it('handles adjacent marks', () => {
    const segments = parseMarks('<mark>wifi</mark><mark>password</mark>');
    expect(segments).toEqual([
      { text: 'wifi', marked: true },
      { text: 'password', marked: true },
    ]);
  });

  it('returns one plain segment when no marks', () => {
    expect(parseMarks('plain text')).toEqual([{ text: 'plain text', marked: false }]);
  });

  it('handles empty input', () => {
    expect(parseMarks('')).toEqual([]);
  });

  it('does not treat partial tags as marks', () => {
    const segments = parseMarks('a <mark> b');
    expect(segments).toEqual([{ text: 'a <mark> b', marked: false }]);
  });
});

describe('stripMarks', () => {
  it('removes tags and keeps text', () => {
    expect(stripMarks('<mark>wifi</mark> <mark>password</mark>')).toBe('wifi password');
  });
});
