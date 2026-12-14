import { describe, expect, it } from '@jest/globals';
import { readSignInLink } from '../signInLink';

describe('readSignInLink', () => {
  it('finds the code on the phone and on the web', () => {
    expect(readSignInLink('triathlon:///?code=abc-123')).toEqual({ kind: 'code', code: 'abc-123' });
    expect(readSignInLink('http://localhost:8081/?code=abc-123#')).toEqual({ kind: 'code', code: 'abc-123' });
  });
  it('explains an expired link, wherever the error is', () => {
    const expired = { kind: 'error', message: 'That link has expired or was already used. Send a new one.' };
    expect(readSignInLink('triathlon:///#error=access_denied&error_code=otp_expired')).toEqual(expired);
    expect(readSignInLink('http://localhost:8081/?error=access_denied&error_code=otp_expired#error=access_denied')).toEqual(expired);
  });
  it('leaves other links alone, including WHOOP’s', () => {
    expect(readSignInLink('triathlon:///')).toBeNull();
    expect(readSignInLink('triathlon:///session/1')).toBeNull();
    expect(readSignInLink('triathlon:///?whoop=error&reason=token&error=x')).toBeNull();
  });
});
