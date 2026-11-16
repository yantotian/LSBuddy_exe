import { describe, expect, it } from 'vitest';
import { CLIENT_VERSION, compareClientSemver } from './client';

describe('CLIENT_VERSION', () => {
  it('is a semver-like version string', () => {
    expect(CLIENT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('compareClientSemver', () => {
  it('orders major, minor, and patch versions', () => {
    expect(compareClientSemver('1.0.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareClientSemver('0.2.0', '0.1.9')).toBeGreaterThan(0);
    expect(compareClientSemver('0.1.1', '0.1.0')).toBeGreaterThan(0);
    expect(compareClientSemver('0.1.0', '0.1.1')).toBeLessThan(0);
  });

  it('ignores leading v and build suffixes', () => {
    expect(compareClientSemver('v1.2.3', '1.2.3')).toBe(0);
    expect(compareClientSemver('1.2.3+build.10', '1.2.3')).toBe(0);
  });
});
